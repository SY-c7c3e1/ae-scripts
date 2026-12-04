// CropCompToLayers.core.test.js
// CropCompToLayers.core.js のロジックを、AE本体を起動せずに検証するテスト。
// 実行: npm test （リポジトリ直下） または node --test このファイル

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Core = require("../CropCompToLayers.core.js");

const FD = 1 / 30;
const close = (a, b) => Math.abs(a - b) < 1e-9;

test("toNumber: 全角数字・px表記・マイナスを読める", () => {
    assert.equal(Core.toNumber("20", 0), 20);
    assert.equal(Core.toNumber("２０", 0), 20);
    assert.equal(Core.toNumber("20px", 0), 20);
    assert.equal(Core.toNumber("-10", 0), -10);
    assert.equal(Core.toNumber("ー５", 0), -5);
    assert.equal(Core.toNumber("", 7), 7);
    assert.equal(Core.toNumber("abc", 7), 7);
});

test("normalizePad: 一括指定と個別指定", () => {
    assert.deepEqual(Core.normalizePad(true, "10", "1", "2", "3", "4"), { t: 10, b: 10, l: 10, r: 10 });
    assert.deepEqual(Core.normalizePad(false, "10", "1", "2", "3", "4"), { t: 1, b: 2, l: 3, r: 4 });
    assert.deepEqual(Core.normalizePad(false, "", "", "x", "2.6", "-1"), { t: 0, b: 0, l: 3, r: -1 });
});

test("getSampleTimes: 現在フレームは1つだけ", () => {
    assert.deepEqual(Core.getSampleTimes("current", 1.5, 0, 10, FD, 1), [1.5]);
});

test("getSampleTimes: ワークエリア全フレーム（30fps・1秒 = 30フレーム）", () => {
    const t = Core.getSampleTimes("workarea", 0, 2, 1, FD, 1);
    assert.equal(t.length, 30);
    assert.ok(close(t[0], 2));
    assert.ok(close(t[29], 2 + 29 * FD));
});

test("getSampleTimes: 間隔指定でも最終フレームを含む", () => {
    const t = Core.getSampleTimes("workarea", 0, 0, 1, FD, 7);   // 0,7,14,21,28 + 29
    assert.equal(t.length, 6);
    assert.ok(close(t[t.length - 1], 29 * FD));
    const t2 = Core.getSampleTimes("workarea", 0, 0, 1, FD, 29); // 0,29 → 重複しない
    assert.equal(t2.length, 2);
});

test("getSampleTimes: 浮動小数の誤差でフレーム数がずれない（29.97fps）", () => {
    const fd = 1001 / 30000;
    const t = Core.getSampleTimes("workarea", 0, 0, 300 * fd, fd, 1);
    assert.equal(t.length, 300);
});

test("filterTimesForLayer: ワークエリア時はレイヤーの表示区間だけ", () => {
    const times = [0, 1, 2, 3, 4];
    assert.deepEqual(Core.filterTimesForLayer(times, "workarea", 1, 3), [1, 2]);
    assert.deepEqual(Core.filterTimesForLayer(times, "current", 1, 3), times);
});

test("unionBox / boxFromMinMax", () => {
    const a = { minX: 0, minY: 10, maxX: 100, maxY: 50 };
    const b = { minX: -20, minY: 20, maxX: 80, maxY: 200 };
    assert.deepEqual(Core.unionBox(a, b), { minX: -20, minY: 10, maxX: 100, maxY: 200 });
    assert.deepEqual(Core.unionBox(null, b), b);
    assert.equal(Core.unionBox(null, null), null);
    assert.equal(Core.boxFromMinMax([5, 5], [5, 5]), null);          // 空のテキストなど
    assert.deepEqual(Core.boxFromMinMax([1, 2], [3, 4]), { minX: 1, minY: 2, maxX: 3, maxY: 4 });
});

test("computeCropRect: 余白なし・端数は外側に丸める", () => {
    const r = Core.computeCropRect({ minX: 100.4, minY: 50.6, maxX: 300.2, maxY: 250.9 },
                                   { t: 0, b: 0, l: 0, r: 0 }, false);
    assert.deepEqual(r, { left: 100, top: 50, width: 201, height: 201 });
});

test("computeCropRect: ちょうど整数の値は余計に広げない", () => {
    const r = Core.computeCropRect({ minX: 100, minY: 50, maxX: 300, maxY: 250 },
                                   { t: 0, b: 0, l: 0, r: 0 }, false);
    assert.deepEqual(r, { left: 100, top: 50, width: 200, height: 200 });
});

test("computeCropRect: 上下左右別の余白", () => {
    const r = Core.computeCropRect({ minX: 100, minY: 50, maxX: 300, maxY: 250 },
                                   { t: 10, b: 20, l: 30, r: 40 }, false);
    assert.deepEqual(r, { left: 70, top: 40, width: 270, height: 230 });
});

test("computeCropRect: 偶数揃え", () => {
    const r = Core.computeCropRect({ minX: 0, minY: 0, maxX: 201, maxY: 99 },
                                   { t: 0, b: 0, l: 0, r: 0 }, true);
    assert.equal(r.width, 202);
    assert.equal(r.height, 100);
});

test("computeCropRect: 小さすぎ・大きすぎ・範囲なしはエラー", () => {
    const z = { t: 0, b: 0, l: 0, r: 0 };
    assert.ok(Core.computeCropRect({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, { t: -50, b: -50, l: 0, r: 0 }, false).error);
    assert.ok(Core.computeCropRect({ minX: 0, minY: 0, maxX: 40000, maxY: 100 }, z, false).error);
    assert.ok(Core.computeCropRect(null, z, false).error);
});

test("buildExpr: min/max と extents の切り替え", () => {
    const e1 = Core.buildExpr(false, true);
    assert.match(e1, /sourceRectAtTime\(time, true\)/);
    assert.match(e1, /Math\.min/);
    const e2 = Core.buildExpr(true, false);
    assert.match(e2, /sourceRectAtTime\(time, false\)/);
    assert.match(e2, /Math\.max/);
});

test("buildExpr: 生成したエクスプレッションが正しい外接矩形を返す（toComp を模擬）", () => {
    // 90度回転 + 2倍スケール + 位置(500,300) の変換を模擬
    const sandbox = (expr, rect, toComp) =>
        new Function("sourceRectAtTime", "toComp", "time", expr.replace(/\[x, y\];\s*$/, "return [x, y];"))(
            () => rect, toComp, 0);
    const toComp = ([x, y]) => [500 - y * 2, 300 + x * 2];
    const rect = { left: -50, top: -25, width: 100, height: 50 };
    const mn = sandbox(Core.buildExpr(false, false), rect, toComp);
    const mx = sandbox(Core.buildExpr(true, false), rect, toComp);
    assert.deepEqual(mn, [450, 200]);
    assert.deepEqual(mx, [550, 400]);
});
