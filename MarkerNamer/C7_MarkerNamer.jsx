// C7_MarkerNamer.jsx  v0.4
// マーカーの名前付け＋コピー＆ペーストをまとめたパネル
//
// ■ 名前付け（v0.4〜 ボタンでマーカーを打つ）
//   1. 音源レイヤーを選択（マーカーが無くてもOK）
//   2. CTIを置きたい位置に動かす
//   3. 名前ボタンを押す → その位置に名前付きマーカーが打たれる
//   ※ CTIがちょうど既存マーカーの上なら、増やさず名前だけ付け替えて
//     次のマーカーへ移動（◀ ▶ で移動しながらの付け直しも従来どおりできる）。
//   ※ 「削除」で CTI 位置のマーカーを消す。
//   ※ 連番（01_ など）は自動で振り直し。OPTS.noNumber の名前は番号なし。
//   ※ A/B/C ボタンは「何番か」を自動で判断（1A→1B→2A…、2C の次の C は 3C）。
//     ボタンには、今の位置で押したときに付く名前が表示される。
//
// ■ マーカーコピー（旧 MarkerCopy.jsx を統合）
//   1. コピー元のレイヤー（未選択ならコンポ）で [Copy]
//   2. ペースト先のレイヤー（未選択ならコンポ）で [Paste]
//
// ロジック本体は MarkerNamer.core.js / MarkerCopy.core.js に分離している
// （Node上でのテスト対象はそちら）。
// ScriptUI Panels に置く場合は .core.js の2ファイルも同じフォルダに置くこと。

#include "MarkerNamer.core.js"
#include "MarkerCopy.core.js"

(function (thisObj) {

    // ── 設定 ────────────────────────────────────────────────────
    var PRESETS  = [
        "intro", "A", "B", "C",
        "D", "E", "Theme", "Kanso",
        "outro", "atk"
    ];
    var SECTION_LETTERS = ["A", "B", "C", "D", "E"];  // セクションのボタン
    var OPTS     = {
        noNumber:     ["atk"],          // 連番（01_）を付けない名前
        digits:       2,                // 連番の桁数（2 → 01_）
        roundLetters: ["A", "B", "C"]   // 「何番か」を付けるセクション（D・Eはそのまま）
    };
    var ROW_SIZE = 4;        // 1行に並べるボタン数

    var Core = MarkerNamerCore;

    function newMarkerValue() { return new MarkerValue(""); }

    // ── AEへのアクセス ──────────────────────────────────────────
    // needMarkers: true ならマーカーが1つも無いときは止める（名前付けモード・移動用）
    function getCtx(silent, needMarkers) {
        var comp = app.project.activeItem;
        if (!(comp && comp instanceof CompItem)) {
            if (!silent) alert("コンポジションを開いてください");
            return null;
        }
        if (comp.selectedLayers.length === 0) {
            if (!silent) alert("音源レイヤーを選択してください");
            return null;
        }
        var mk = comp.selectedLayers[0].property("ADBE Marker");
        if (needMarkers && mk.numKeys === 0) {
            if (!silent) alert("選択レイヤーにマーカーがありません");
            return null;
        }
        return { comp: comp, mk: mk };
    }

    function curIdx(ctx) {
        return Core.currentIndex(ctx.mk, ctx.comp.time, ctx.comp.frameDuration);
    }

    function moveTo(ctx, idx) {
        if (idx < 1 || idx > ctx.mk.numKeys) return;
        ctx.comp.time = ctx.mk.keyTime(idx);
    }

    // ── ボタンの動作 ────────────────────────────────────────────
    // CTI位置に名前付きマーカーを打つ。
    // 既存マーカーの上なら名前だけ付け替えて、次のマーカーへ移動する。
    function addName(name) {
        var ctx = getCtx(false, false); if (!ctx) return;
        var existed = Core.locate(ctx.mk, ctx.comp.time, ctx.comp.frameDuration).exists;
        app.beginUndoGroup("Marker Namer: " + name);
        var idx = Core.addAt(ctx.mk, ctx.comp.time, ctx.comp.frameDuration, name, OPTS, newMarkerValue);
        if (existed) moveTo(ctx, idx + 1);
        app.endUndoGroup();
        updateStatus();
    }

    function removeHere() {
        var ctx = getCtx(false, false); if (!ctx) return;
        app.beginUndoGroup("Marker Namer: 削除");
        var ok = Core.removeAt(ctx.mk, ctx.comp.time, ctx.comp.frameDuration, OPTS);
        app.endUndoGroup();
        if (!ok) alert("CTIの位置にマーカーがありません");
        updateStatus();
    }

    function isSectionLetter(p) {
        for (var i = 0; i < SECTION_LETTERS.length; i++) {
            if (SECTION_LETTERS[i] === p) return true;
        }
        return false;
    }

    // プリセットボタン：A〜E は番号を自動で決めてから付ける
    // 今の位置でそのボタンを押したら付く名前
    function nameFor(ctx, p) {
        if (!isSectionLetter(p)) return p;
        var idx = Core.locate(ctx.mk, ctx.comp.time, ctx.comp.frameDuration).idx;
        return Core.resolveSection(ctx.mk, idx, p, OPTS);
    }

    function applyPreset(p) {
        var ctx = getCtx(false, false); if (!ctx) return;
        addName(nameFor(ctx, p));
    }

    function step(dir) {
        var ctx = getCtx(false, true); if (!ctx) return;
        moveTo(ctx, curIdx(ctx) + dir);
        updateStatus();
    }

    function renumberOnly() {
        var ctx = getCtx(false, true); if (!ctx) return;
        app.beginUndoGroup("Marker Namer: 連番振り直し");
        Core.renumber(ctx.mk, OPTS);
        app.endUndoGroup();
        updateStatus();
    }

    // ── UI ──────────────────────────────────────────────────────
    var win = (thisObj instanceof Panel)
        ? thisObj
        : new Window("palette", "Marker Namer", undefined, { resizeable: true });
    win.orientation = "column";
    win.alignChildren = ["fill", "top"];
    win.spacing = 6;
    win.margins = 8;

    var status = win.add("statictext", undefined, "音源レイヤーを選んで開始", { truncate: "end" });

    // 名前ボタン
    var pGroup = win.add("panel", undefined, "名前");
    pGroup.alignChildren = ["fill", "top"];
    var row;
    var sectionButtons = [];   // 表示を切り替えるボタン [{btn, letter}]
    for (var i = 0; i < PRESETS.length; i++) {
        if (i % ROW_SIZE === 0) {
            row = pGroup.add("group");
            row.alignChildren = ["fill", "center"];
            row.spacing = 4;
        }
        var b = row.add("button", undefined, PRESETS[i]);
        b.preferredSize = [48, 24];
        b.onClick = (function (n) { return function () { applyPreset(n); }; })(PRESETS[i]);
        if (isSectionLetter(PRESETS[i])) sectionButtons.push({ btn: b, letter: PRESETS[i] });
    }

    // 自由入力
    var fGroup = win.add("group");
    fGroup.alignChildren = ["fill", "center"];
    var freeTxt = fGroup.add("edittext", undefined, "");
    freeTxt.characters = 10;
    fGroup.add("button", undefined, "付ける").onClick = function () {
        var n = freeTxt.text.replace(/^\s+|\s+$/g, "");
        if (n !== "") addName(n);
    };

    // 移動・操作
    var nav = win.add("group");
    nav.alignChildren = ["fill", "center"];
    nav.add("button", undefined, "◀ 前").onClick = function () { step(-1); };
    nav.add("button", undefined, "スキップ ▶").onClick = function () { step(1); };

    var tools = win.add("group");
    tools.alignChildren = ["fill", "center"];
    tools.add("button", undefined, "削除").onClick = removeHere;
    tools.add("button", undefined, "連番振り直し").onClick = renumberOnly;

    // ── マーカーコピー ──────────────────────────────────────────
    var clipboard = {
        markers:    [],   // [{time, obj}]
        sourceType: "",   // "layer" | "comp"
        sourceName: ""    // 表示用
    };

    var secCopy = win.add("panel", undefined, "マーカーコピー");
    secCopy.orientation = "column";
    secCopy.alignChildren = ["fill", "top"];
    secCopy.spacing = 4;

    var lblClip   = secCopy.add("statictext", undefined, "クリップボード：（空）", { truncate: "end" });
    var lblResult = secCopy.add("statictext", undefined, "", { truncate: "end" });

    var cpGroup = secCopy.add("group");
    cpGroup.alignChildren = ["fill", "center"];
    var btnCopy  = cpGroup.add("button", undefined, "Copy");
    var btnPaste = cpGroup.add("button", undefined, "Paste");

    var chkPosition    = secCopy.add("checkbox", undefined, "現在位置にペースト（先頭をCTIに合わせる）");
    var chkKeep        = secCopy.add("checkbox", undefined, "既存マーカーを保持（追記）");
    var chkLayerOffset = secCopy.add("checkbox", undefined, "レイヤーのイン点をオフセットに使う");

    function getActiveComp() {
        var c = app.project.activeItem;
        return (c && c instanceof CompItem) ? c : null;
    }

    function updateClip() {
        if (clipboard.markers.length === 0) {
            lblClip.text = "クリップボード：（空）";
        } else {
            lblClip.text = (clipboard.sourceType === "layer" ? "レイヤー：" : "コンポ：")
                         + clipboard.sourceName + "（" + clipboard.markers.length + "個）";
        }
    }

    btnCopy.onClick = function () {
        var comp = getActiveComp();
        if (!comp) { alert("アクティブなコンポジションを開いてください。"); return; }

        var layers  = comp.selectedLayers;
        var markers = [];
        var names   = [];

        if (layers.length > 0) {
            // レイヤーマーカーをコピー
            for (var i = 0; i < layers.length; i++) {
                var lm  = layers[i].property("Marker");
                var off = chkLayerOffset.value ? layers[i].startTime : 0;
                var ml  = MarkerCopyCore.collectFromProp(lm);
                for (var k = 0; k < ml.length; k++) ml[k].time += off;
                markers = markers.concat(ml);
                names.push(layers[i].name);
            }
            clipboard.sourceType = "layer";
            clipboard.sourceName = names.join(", ");
        } else {
            // コンポマーカーをコピー
            markers = MarkerCopyCore.collectFromProp(comp.markerProperty);
            clipboard.sourceType = "comp";
            clipboard.sourceName = comp.name;
        }

        if (markers.length === 0) {
            alert("マーカーが見つかりませんでした。");
            return;
        }

        clipboard.markers = markers;
        lblResult.text = "";
        updateClip();
    };

    btnPaste.onClick = function () {
        if (clipboard.markers.length === 0) {
            alert("クリップボードが空です。先に Copy してください。");
            return;
        }

        var comp = getActiveComp();
        if (!comp) { alert("アクティブなコンポジションを開いてください。"); return; }

        var layers = comp.selectedLayers;
        var cti    = comp.time;
        var total  = 0;
        var pasteOptions = { usePosition: chkPosition.value, keepExisting: chkKeep.value };

        app.beginUndoGroup("Marker Namer: Paste");
        try {
            if (layers.length > 0) {
                for (var i = 0; i < layers.length; i++) {
                    var lm  = layers[i].property("Marker");
                    var off = chkLayerOffset.value ? layers[i].startTime : 0;
                    total  += MarkerCopyCore.pasteToMarkerProp(lm, cti, off, clipboard.markers, pasteOptions);
                }
                lblResult.text = "✅ " + total + "個を " + layers.length + "レイヤーにペースト";
            } else {
                total = MarkerCopyCore.pasteToMarkerProp(comp.markerProperty, cti, 0, clipboard.markers, pasteOptions);
                lblResult.text = "✅ " + total + "個をコンポにペースト";
            }
        } catch (e) {
            alert("エラー：" + e.toString());
        } finally {
            app.endUndoGroup();
        }
        updateStatus();
    };

    function updateStatus() {
        var ctx = getCtx(true, false);
        if (!ctx) {
            for (var j = 0; j < sectionButtons.length; j++) sectionButtons[j].btn.text = sectionButtons[j].letter;
            return;
        }
        var loc = Core.locate(ctx.mk, ctx.comp.time, ctx.comp.frameDuration);
        if (loc.exists) {
            var cur = ctx.mk.keyValue(loc.idx).comment;
            status.text = loc.idx + " / " + ctx.mk.numKeys + " : " + (cur === "" ? "（未命名）" : cur) + " → 押すと付け替え";
        } else {
            status.text = "マーカーなし → 押すと追加（全" + ctx.mk.numKeys + "個）";
        }
        // A/B/C ボタンに「今押したら付く名前」を表示
        for (var i = 0; i < sectionButtons.length; i++) {
            var sb = sectionButtons[i];
            sb.btn.text = nameFor(ctx, sb.letter);
        }
    }

    // タイムラインでCTIを動かした後も、パネルにマウスを乗せれば表示が追いつくようにする
    try {
        win.addEventListener("mouseover", function () {
            try { updateStatus(); } catch (e) {}
        });
    } catch (e) {}

    win.onResizing = win.onResize = function () { this.layout.resize(); };
    if (win instanceof Window) { win.center(); win.show(); }
    else { win.layout.layout(true); }

})(this);
