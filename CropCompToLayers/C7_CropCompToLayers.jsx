// C7_CropCompToLayers.jsx  v1.0.1
// 選択レイヤーの表示範囲に合わせてコンポをクロップする（余白指定つき）
//
// ■ 使い方
//   1. 基準にしたいレイヤーを選択（複数可）
//   2. 余白を入力して [クロップ]
//      [計測だけ] を押すとサイズを確認するだけでコンポは変わらない
//
// ■ オプション
//   ・計測するフレーム: 現在のフレーム / ワークエリア全体（動きも含める）
//   ・シェイプの線幅などはみ出しも含める
//   ・サイズを偶数に揃える（書き出し向け）
//
// ■ しくみ
//   各レイヤーに一時的な Point Control を2つ足し、sourceRectAtTime() と
//   toComp() のエクスプレッションでコンプ上の範囲を測ってすぐ削除する。
//   スケール・回転・親子付け・3Dレイヤーも正しく測れる。
//   レイヤーの移動は一時ヌルへの親子付けで行うので、キーフレームも一緒にずれる。
//   Ctrl+Z 1回で元に戻せる。
//
// ロジック本体は CropCompToLayers.core.js に分離している（Node上でのテスト対象）。
// ScriptUI Panels に置く場合は .core.js も同じフォルダに置くこと。
//
// 旧 AutoCropComposition.jsx（毎フレーム comp.time を動かして全レイヤーを
// 調べるため重く、カメラ等でエラーになっていた）の置き換え。

#include "CropCompToLayers.core.js"

(function (thisObj) {

    var SCRIPT_NAME = "C7 Crop Comp To Layers";
    var VERSION = "1.0.1";
    var SECTION = "C7_CropCompToLayers";
    var MAX_SAMPLES = 20000;   // レイヤー数 × フレーム数 の上限目安

    var Core = CropCompToLayersCore;

    // ── 設定の保存 ───────────────────────────────────────────────
    function getSetting(key, def) {
        try {
            if (app.settings.haveSetting(SECTION, key)) return app.settings.getSetting(SECTION, key);
        } catch (e) {}
        return def;
    }
    function saveSetting(key, val) {
        try { app.settings.saveSetting(SECTION, key, String(val)); } catch (e) {}
    }

    // ── AEまわり ─────────────────────────────────────────────────
    function getActiveComp() {
        var item = app.project ? app.project.activeItem : null;
        return (item && item instanceof CompItem) ? item : null;
    }

    // テキスト・シェイプ・平面・フッテージ・ヌル・プリコンプが対象。
    // カメラ・ライト・音声のみのレイヤーは除外
    function isMeasurable(layer) {
        if (layer instanceof CameraLayer || layer instanceof LightLayer) return false;
        var mn = "";
        try { mn = layer.matchName; } catch (eMn) {}
        if (mn === "ADBE Camera Layer" || mn === "ADBE Light Layer") return false;
        var isTextOrShape = (mn === "ADBE Text Layer") || (mn === "ADBE Vector Layer") ||
                            (layer instanceof TextLayer) || (layer instanceof ShapeLayer);
        if (!isTextOrShape) {
            try { if (!layer.hasVideo) return false; } catch (e) { return false; }
        }
        try { if (!layer.property("ADBE Effect Parade")) return false; } catch (e2) { return false; }
        return true;
    }

    // 1レイヤーの外接矩形（コンプ座標）。計測できなければ null
    function measureLayer(layer, times, opts, warnings) {
        var wasLocked = layer.locked;
        var parade = null, idxMin = -1, idxMax = -1;
        var box = null;

        try {
            if (wasLocked) layer.locked = false;
            parade = layer.property("ADBE Effect Parade");

            // エフェクトを足すと既存の参照が無効になるので、番号で持ち直す
            idxMin = parade.addProperty("ADBE Point Control").propertyIndex;
            idxMax = parade.addProperty("ADBE Point Control").propertyIndex;

            var pMin = parade.property(idxMin).property(1);
            pMin.expression = Core.buildExpr(false, opts.extents);
            var pMax = parade.property(idxMax).property(1);
            pMax.expression = Core.buildExpr(true, opts.extents);

            if (pMin.expressionError || pMax.expressionError) {
                warnings.push(layer.name + "：エクスプレッションエラーのためスキップ");
            } else {
                var useTimes = Core.filterTimesForLayer(times, opts.mode, layer.inPoint, layer.outPoint);
                for (var j = 0; j < useTimes.length; j++) {
                    var b = Core.boxFromMinMax(pMin.valueAtTime(useTimes[j], false),
                                               pMax.valueAtTime(useTimes[j], false));
                    box = Core.unionBox(box, b);
                }
                if (!box) warnings.push(layer.name + "：表示範囲がないためスキップ");
            }
        } catch (e) {
            warnings.push(layer.name + "：計測できませんでした（" + e.toString() + "）");
            box = null;
        } finally {
            try {
                if (parade) {
                    if (idxMax > 0) parade.property(idxMax).remove();   // 後ろから消す
                    if (idxMin > 0) parade.property(idxMin).remove();
                }
            } catch (e2) {}
            try { if (wasLocked) layer.locked = true; } catch (e3) {}
        }
        return box;
    }

    function measureSelection(comp, opts) {
        var sel = comp.selectedLayers;
        var targets = [];
        var warnings = [];
        var i;
        for (i = 0; i < sel.length; i++) {
            if (isMeasurable(sel[i])) targets.push(sel[i]);
            else warnings.push(sel[i].name + "：カメラ・ライト・音声のみのレイヤーのためスキップ");
        }
        if (targets.length === 0) {
            return { error: "計測できるレイヤーが選択されていません。", warnings: warnings };
        }

        var times = Core.getSampleTimes(opts.mode, comp.time, comp.workAreaStart,
                                        comp.workAreaDuration, comp.frameDuration, opts.step);
        if (times.length * targets.length > MAX_SAMPLES) {
            return {
                error: "計測回数が多すぎます（" + (times.length * targets.length) + "回）。\n" +
                       "間隔フレームを大きくするか、ワークエリアを短くしてください。",
                warnings: warnings
            };
        }

        var box = null;
        for (i = 0; i < targets.length; i++) {
            box = Core.unionBox(box, measureLayer(targets[i], times, opts, warnings));
        }

        var rect = Core.computeCropRect(box, opts.pad, opts.even);
        rect.warnings = warnings;
        rect.layerCount = targets.length;
        rect.sampleCount = times.length;
        return rect;
    }

    // 全レイヤーをずらしてコンプサイズを変更。位置にエクスプレッションがあるレイヤー名を返す
    function applyCrop(comp, m) {
        var lockInfo = [];
        var reparented = [];
        var hasPosExpr = [];
        var i, L;

        // ロック解除（親子付けのため）
        for (i = 1; i <= comp.numLayers; i++) {
            L = comp.layer(i);
            lockInfo.push(L.locked);
            if (L.locked) L.locked = false;
        }

        var nul = null;
        try {
            nul = comp.layers.addNull();
            nul.name = "__C7_crop_tmp__";
            nul.transform.position.setValue([0, 0]);

            // 親のないレイヤーを一時ヌルにつなぐ（AEが位置を補正するので見た目は変わらない）
            for (i = 1; i <= comp.numLayers; i++) {
                L = comp.layer(i);
                if (L.index === nul.index) continue;
                if (L.parent === null) {
                    try {
                        if (L.transform.position.expressionEnabled) hasPosExpr.push(L.name);
                    } catch (ePos) {}
                    L.parent = nul;
                    reparented.push(L);
                }
            }

            nul.transform.position.setValue([-m.left, -m.top]);
            comp.width = m.width;
            comp.height = m.height;

            for (i = 0; i < reparented.length; i++) {
                reparented[i].parent = null;
            }
        } finally {
            if (nul) { try { nul.remove(); } catch (eRm) {} }
            // ヌル削除後なので番号は元通り → ロックを戻す
            for (i = 1; i <= comp.numLayers && i <= lockInfo.length; i++) {
                try { if (lockInfo[i - 1]) comp.layer(i).locked = true; } catch (eL) {}
            }
        }
        return hasPosExpr;
    }

    // ── UI ───────────────────────────────────────────────────────
    function buildUI(thisObj) {
        var win = (thisObj instanceof Panel)
            ? thisObj
            : new Window("palette", SCRIPT_NAME + " v" + VERSION, undefined, { resizeable: true });

        win.orientation = "column";
        win.alignChildren = ["fill", "top"];
        win.spacing = 8;
        win.margins = 10;

        // 余白
        var pPad = win.add("panel", undefined, "余白 (px)");
        pPad.orientation = "column";
        pPad.alignChildren = ["left", "top"];
        pPad.margins = [10, 15, 10, 10];

        var gAll = pPad.add("group");
        var chkUni = gAll.add("checkbox", undefined, "上下左右 同じ値");
        var etAll = gAll.add("edittext", undefined, getSetting("padAll", "0")); etAll.characters = 5;

        var g1 = pPad.add("group");
        g1.add("statictext", undefined, "上");
        var etT = g1.add("edittext", undefined, getSetting("padT", "0")); etT.characters = 4;
        g1.add("statictext", undefined, "下");
        var etB = g1.add("edittext", undefined, getSetting("padB", "0")); etB.characters = 4;

        var g2 = pPad.add("group");
        g2.add("statictext", undefined, "左");
        var etL = g2.add("edittext", undefined, getSetting("padL", "0")); etL.characters = 4;
        g2.add("statictext", undefined, "右");
        var etR = g2.add("edittext", undefined, getSetting("padR", "0")); etR.characters = 4;

        chkUni.value = getSetting("uniform", "true") === "true";

        // 計測フレーム
        var pTime = win.add("panel", undefined, "計測するフレーム");
        pTime.orientation = "column";
        pTime.alignChildren = ["left", "top"];
        pTime.margins = [10, 15, 10, 10];
        var rbCur = pTime.add("radiobutton", undefined, "現在のフレーム");
        var rbWA = pTime.add("radiobutton", undefined, "ワークエリア全体（動きも含める）");
        var gStep = pTime.add("group");
        gStep.add("statictext", undefined, "   間隔");
        var etStep = gStep.add("edittext", undefined, getSetting("step", "1")); etStep.characters = 4;
        gStep.add("statictext", undefined, "フレームごと");
        if (getSetting("mode", "current") === "workarea") rbWA.value = true; else rbCur.value = true;

        // オプション
        var pOpt = win.add("panel", undefined, "オプション");
        pOpt.orientation = "column";
        pOpt.alignChildren = ["left", "top"];
        pOpt.margins = [10, 15, 10, 10];
        var chkExt = pOpt.add("checkbox", undefined, "シェイプの線幅などはみ出しも含める");
        var chkEven = pOpt.add("checkbox", undefined, "サイズを偶数に揃える（書き出し向け）");
        chkExt.value = getSetting("extents", "true") === "true";
        chkEven.value = getSetting("even", "false") === "true";

        // ボタン
        var gBtn = win.add("group");
        gBtn.alignment = ["fill", "top"];
        var btnMeasure = gBtn.add("button", undefined, "計測だけ");
        var btnCrop = gBtn.add("button", undefined, "クロップ");
        btnMeasure.alignment = ["fill", "center"];
        btnCrop.alignment = ["fill", "center"];

        var stInfo = win.add("statictext", undefined, "レイヤーを選択して実行してください。", { multiline: true });
        stInfo.alignment = ["fill", "top"];
        stInfo.preferredSize.height = 48;

        function refreshEnable() {
            etAll.enabled = chkUni.value;
            etT.enabled = etB.enabled = etL.enabled = etR.enabled = !chkUni.value;
            etStep.enabled = rbWA.value;
        }
        chkUni.onClick = refreshEnable;
        rbCur.onClick = refreshEnable;
        rbWA.onClick = refreshEnable;
        refreshEnable();

        function collectOpts() {
            var opts = {
                pad: Core.normalizePad(chkUni.value, etAll.text, etT.text, etB.text, etL.text, etR.text),
                mode: rbWA.value ? "workarea" : "current",
                step: Math.max(1, Math.round(Core.toNumber(etStep.text, 1))),
                extents: chkExt.value,
                even: chkEven.value
            };
            saveSetting("uniform", chkUni.value);
            saveSetting("padAll", etAll.text);
            saveSetting("padT", etT.text); saveSetting("padB", etB.text);
            saveSetting("padL", etL.text); saveSetting("padR", etR.text);
            saveSetting("mode", opts.mode);
            saveSetting("step", opts.step);
            saveSetting("extents", opts.extents);
            saveSetting("even", opts.even);
            return opts;
        }

        function run(doCrop) {
            var comp = getActiveComp();
            if (!comp) { alert("コンポジションをアクティブにしてください。", SCRIPT_NAME); return; }
            if (comp.selectedLayers.length === 0) { alert("クロップの基準にするレイヤーを選択してください。", SCRIPT_NAME); return; }

            var opts = collectOpts();
            var before = comp.width + " x " + comp.height;

            app.beginUndoGroup(SCRIPT_NAME);
            try {
                var m = measureSelection(comp, opts);
                if (m.error) {
                    stInfo.text = m.error;
                    alert(m.error + (m.warnings.length ? "\n\n" + m.warnings.join("\n") : ""), SCRIPT_NAME);
                    return;
                }

                var info = "結果: " + m.width + " x " + m.height + "（元 " + before + "）\n" +
                           "原点ずれ: X " + m.left + " / Y " + m.top +
                           "   [" + m.layerCount + "レイヤー / " + m.sampleCount + "フレーム]";

                if (doCrop) {
                    var exprLayers = applyCrop(comp, m);
                    info = "クロップしました。\n" + info;
                    if (exprLayers.length) {
                        m.warnings.push("位置にエクスプレッションがあるレイヤーはずれる可能性があります:\n  " + exprLayers.join(", "));
                    }
                }
                stInfo.text = info;
                if (m.warnings.length) alert(m.warnings.join("\n"), SCRIPT_NAME);
            } catch (e) {
                alert("エラー: " + e.toString() + (e.line ? "（" + e.line + "行目）" : ""), SCRIPT_NAME);
            } finally {
                app.endUndoGroup();
            }
        }

        btnMeasure.onClick = function () { run(false); };
        btnCrop.onClick = function () { run(true); };

        win.onResizing = win.onResize = function () { this.layout.resize(); };
        win.layout.layout(true);
        return win;
    }

    var ui = buildUI(thisObj);
    if (ui instanceof Window) {
        ui.center();
        ui.show();
    }

})(this);
