/*
  Put Rendered Footage into Same-Named Comps (Ignore Extension + Solo)
  - フッテージ名の拡張子を除いてコンポ名と比較
  - 日本語OK
  - 最上段に追加 or 置換
  - そのレイヤーだけ Solo ON（※無効レイヤーはSolo操作しない）
  - 差し込んだ素材をプロジェクトの「prerenda」フォルダへ移動
      ・prerendaフォルダが無ければルートに作成
      ・中に「+1125」のような日付フォルダがあれば、一番新しい日付のフォルダへ
*/

(function () {

    function isCompItem(it) {
        return it && (it instanceof CompItem);
    }

    function isAddableItem(it) {
        return it && ((it instanceof FootageItem) || (it instanceof CompItem));
    }

    function stripExtension(name) {
        var idx = name.lastIndexOf(".");
        if (idx > 0) return name.substring(0, idx);
        return name;
    }

    // ★名前を直接オブジェクトのキーにすると、"watch" "toString" "constructor" など
    //   ExtendScript の組み込みプロパティ名と衝突して map[key] が関数になってしまう。
    //   接頭辞を付けて衝突しないキーにする。
    function mapKey(name) {
        return "@" + name;
    }

    function collectAllComps() {
        var map = {};
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (isCompItem(it)) {
                var key = mapKey(stripExtension(it.name));
                if (!map.hasOwnProperty(key)) map[key] = [];
                map[key].push(it);
            }
        }
        return map;
    }

    function findLayerByBaseName(comp, baseName) {
        for (var i = 1; i <= comp.numLayers; i++) {
            var lyr = comp.layer(i);
            if (stripExtension(lyr.name) === baseName) return lyr;
        }
        return null;
    }

    // ★ここが修正ポイント：無効レイヤーはsolo操作しない（try/catchも保険）
    function soloOnlyThisLayer(comp, layerToSolo) {
        for (var i = 1; i <= comp.numLayers; i++) {
            var lyr = comp.layer(i);
            try {
                if (lyr.enabled) lyr.solo = false;
            } catch (e) {}
        }
        try {
            if (layerToSolo.enabled) layerToSolo.solo = true;
        } catch (e2) {}
    }

    function addOrReplaceTop(comp, srcItem) {
        var baseName = stripExtension(srcItem.name);
        var layer = findLayerByBaseName(comp, baseName);

        if (layer) {
            try {
                layer.replaceSource(srcItem, false);
            } catch (e) {
                layer = null;
            }
        }

        if (!layer) {
            layer = comp.layers.add(srcItem);
        }

        layer.moveToBeginning();
        layer.name = baseName;

        soloOnlyThisLayer(comp, layer);
    }

    // ===== prerenda フォルダ振り分け =====
    var PRERENDER_FOLDER_NAME = "prerenda";

    // prerendaフォルダを探す（ルート直下を優先）。無ければルートに作成
    function getPrerenderFolder() {
        var root = app.project.rootFolder;
        var found = null;
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if ((it instanceof FolderItem) && it.name === PRERENDER_FOLDER_NAME) {
                if (it.parentFolder === root) return it;
                if (!found) found = it;
            }
        }
        if (found) return found;
        return app.project.items.addFolder(PRERENDER_FOLDER_NAME);
    }

    // "+1125" / "+1125_修正" などから月日を取り出す。該当しなければ null
    function parseDateFolderName(name) {
        var m = /^\+(\d{2})(\d{2})/.exec(name);
        if (!m) return null;
        var mm = parseInt(m[1], 10), dd = parseInt(m[2], 10);
        if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
        return mm * 100 + dd;
    }

    // 年をまたぐ場合（今日が1/5で+1228がある等）は、今日より先の日付を去年扱いにする
    function dateScore(mmdd, todayMMDD) {
        return (mmdd > todayMMDD) ? (mmdd - 10000) : mmdd;
    }

    // prerenda直下の日付フォルダのうち一番新しいもの。無ければ prerenda 自身
    function getTargetFolder(prerender) {
        var now = new Date();
        var todayMMDD = (now.getMonth() + 1) * 100 + now.getDate();
        var best = null, bestScore = null;
        for (var i = 1; i <= prerender.numItems; i++) {
            var it = prerender.item(i);
            if (!(it instanceof FolderItem)) continue;
            var mmdd = parseDateFolderName(it.name);
            if (mmdd === null) continue;
            var sc = dateScore(mmdd, todayMMDD);
            if (best === null || sc > bestScore) {
                best = it;
                bestScore = sc;
            }
        }
        return best || prerender;
    }

    function folderPath(folder) {
        var parts = [];
        var f = folder;
        while (f && f !== app.project.rootFolder) {
            parts.unshift(f.name);
            f = f.parentFolder;
        }
        return parts.join(" / ");
    }

    function main() {
        if (!app.project) {
            alert("プロジェクトが開かれていません。");
            return;
        }

        var sel = app.project.selection;
        if (!sel || sel.length === 0) {
            alert("プロジェクトパネルでフッテージを選択してください。");
            return;
        }

        var compMap = collectAllComps();
        var log = [];
        var inserted = [];

        app.beginUndoGroup("Put Footage Into Same-Named Comps (Ignore Extension + Solo)");

        for (var i = 0; i < sel.length; i++) {
            var item = sel[i];

            if (!isAddableItem(item)) {
                log.push("SKIP : " + item.name);
                continue;
            }

            var baseName = stripExtension(item.name);
            var key = mapKey(baseName);
            var comps = compMap.hasOwnProperty(key) ? compMap[key] : null;

            if (!comps || comps.length === 0) {
                log.push("NG   : 同名コンポなし → " + baseName);
                continue;
            }

            for (var c = 0; c < comps.length; c++) {
                addOrReplaceTop(comps[c], item);
            }
            inserted.push(item);

            if (comps.length > 1) {
                log.push("WARN : 同名コンポ複数 → " + baseName + " (" + comps.length + ")");
            } else {
                log.push("OK   : " + baseName);
            }
        }

        // 差し込みできた素材だけ prerenda（の日付フォルダ）へ移動
        if (inserted.length > 0) {
            var target = getTargetFolder(getPrerenderFolder());
            var moved = 0;
            for (var m = 0; m < inserted.length; m++) {
                try {
                    if (inserted[m].parentFolder !== target) inserted[m].parentFolder = target;
                    moved++;
                } catch (eMove) {
                    log.push("WARN : フォルダ移動失敗 → " + inserted[m].name);
                }
            }
            log.push("");
            log.push("移動先 : " + folderPath(target) + "（" + moved + "件）");
        }

        app.endUndoGroup();

        alert("完了\n\n" + log.join("\n"));
    }

    main();

})();
