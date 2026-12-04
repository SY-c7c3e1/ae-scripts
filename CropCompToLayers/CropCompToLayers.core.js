// CropCompToLayers.core.js
// C7_CropCompToLayers.jsx のロジック本体（UI・AE非依存）。
// ExtendScript と Node.js の両方から読み込める。テスト: __tests__/CropCompToLayers.core.test.js

(function (global) {

    var MIN_SIZE = 4;
    var MAX_SIZE = 30000;

    // 入力欄の文字列 → 数値（全角数字やpx表記もある程度許容）
    function toNumber(str, def) {
        var s = String(str === undefined || str === null ? "" : str);
        s = s.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
             .replace(/[－ー−]/g, "-")
             .replace(/[^\d\.\-]/g, "");
        var n = parseFloat(s);
        return isNaN(n) ? def : n;
    }

    // 余白入力 → {t,b,l,r}（整数px）
    function normalizePad(uniform, all, t, b, l, r) {
        if (uniform) {
            var v = Math.round(toNumber(all, 0));
            return { t: v, b: v, l: v, r: v };
        }
        return {
            t: Math.round(toNumber(t, 0)),
            b: Math.round(toNumber(b, 0)),
            l: Math.round(toNumber(l, 0)),
            r: Math.round(toNumber(r, 0))
        };
    }

    // 計測する時刻のリスト
    // mode: "current" | "workarea"
    function getSampleTimes(mode, currentTime, waStart, waDuration, frameDuration, stepFrames) {
        var times = [];
        if (mode !== "workarea") {
            times.push(currentTime);
            return times;
        }
        var fd = frameDuration;
        var step = Math.max(1, Math.round(stepFrames || 1));
        var total = Math.max(1, Math.round(waDuration / fd));   // ワークエリアのフレーム数
        for (var f = 0; f < total; f += step) {
            times.push(waStart + f * fd);
        }
        var last = waStart + (total - 1) * fd;                   // 最終フレームは必ず含める
        if (Math.abs(times[times.length - 1] - last) > fd * 0.5) times.push(last);
        return times;
    }

    // レイヤーが表示されている時刻だけに絞る（currentモードは絞らない）
    function filterTimesForLayer(times, mode, inPoint, outPoint) {
        if (mode !== "workarea") return times.slice(0);
        var out = [];
        for (var i = 0; i < times.length; i++) {
            if (times[i] >= inPoint && times[i] < outPoint) out.push(times[i]);
        }
        return out;
    }

    // 2つの矩形 {minX,minY,maxX,maxY} の和。どちらかが null ならもう一方
    function unionBox(a, b) {
        if (!a) return b ? { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY } : null;
        if (!b) return { minX: a.minX, minY: a.minY, maxX: a.maxX, maxY: a.maxY };
        return {
            minX: Math.min(a.minX, b.minX),
            minY: Math.min(a.minY, b.minY),
            maxX: Math.max(a.maxX, b.maxX),
            maxY: Math.max(a.maxY, b.maxY)
        };
    }

    // Point Control 2つ（min/max）から読んだ値 → 矩形。幅高さ0なら null
    function boxFromMinMax(minPt, maxPt) {
        if (Math.abs(maxPt[0] - minPt[0]) < 0.0001 && Math.abs(maxPt[1] - minPt[1]) < 0.0001) return null;
        return { minX: minPt[0], minY: minPt[1], maxX: maxPt[0], maxY: maxPt[1] };
    }

    // 外接矩形 + 余白 → 新しいコンプの範囲
    // 戻り値: {left, top, width, height} / {error}
    function computeCropRect(box, pad, even) {
        if (!box) return { error: "選択レイヤーの範囲を取得できませんでした。" };
        var left   = Math.floor(box.minX + 1e-6) - pad.l;
        var top    = Math.floor(box.minY + 1e-6) - pad.t;
        var right  = Math.ceil(box.maxX - 1e-6)  + pad.r;
        var bottom = Math.ceil(box.maxY - 1e-6)  + pad.b;
        var w = right - left;
        var h = bottom - top;
        if (even) {
            if (w % 2 !== 0) w += 1;   // 右・下側に1px足す
            if (h % 2 !== 0) h += 1;
        }
        if (w < MIN_SIZE || h < MIN_SIZE) {
            return { error: "結果のサイズが小さすぎます（" + w + " x " + h + "）。余白を確認してください。" };
        }
        if (w > MAX_SIZE || h > MAX_SIZE) {
            return { error: "結果のサイズが大きすぎます（" + w + " x " + h + "）。最大 " + MAX_SIZE + "px です。" };
        }
        return { left: left, top: top, width: w, height: h };
    }

    // 計測用エクスプレッション（レイヤーの外接矩形をコンプ座標で返す）
    function buildExpr(useMax, extents) {
        var fn = useMax ? "Math.max" : "Math.min";
        return [
            "var r = sourceRectAtTime(time, " + (extents ? "true" : "false") + ");",
            "var c = [toComp([r.left, r.top]),",
            "         toComp([r.left + r.width, r.top]),",
            "         toComp([r.left, r.top + r.height]),",
            "         toComp([r.left + r.width, r.top + r.height])];",
            "var x = c[0][0], y = c[0][1];",
            "for (var i = 1; i < 4; i++) { x = " + fn + "(x, c[i][0]); y = " + fn + "(y, c[i][1]); }",
            "[x, y];"
        ].join("\n");
    }

    var ns = {
        MIN_SIZE: MIN_SIZE,
        MAX_SIZE: MAX_SIZE,
        toNumber: toNumber,
        normalizePad: normalizePad,
        getSampleTimes: getSampleTimes,
        filterTimesForLayer: filterTimesForLayer,
        unionBox: unionBox,
        boxFromMinMax: boxFromMinMax,
        computeCropRect: computeCropRect,
        buildExpr: buildExpr
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = ns;
    } else {
        global.CropCompToLayersCore = ns;
    }
})(this);
