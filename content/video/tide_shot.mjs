// Animates brand/scene.glsl: the canyon fills with water. node content/video/tide_shot.mjs OUTDIR FRAMES
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const [dir, count = "96"] = process.argv.slice(2),
  W = 1280,
  H = 720;
mkdirSync(dir, { recursive: true });
const code = readFileSync(new URL("../../brand/scene.glsl", import.meta.url), "utf8")
  .replaceAll("AA", "1")
  .replaceAll("TIDE", "tideNow")
  .replace("uniform float zoom;", "uniform float zoom; uniform float tideNow;");
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
await page.evaluate(
  ({ code, W, H }) => {
    const c = Object.assign(document.createElement("canvas"), { width: W, height: H }),
      g = c.getContext("webgl2", { preserveDrawingBuffer: true }),
      p = g.createProgram();
    for (const [type, src] of [
      [g.VERTEX_SHADER, "#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0,1);}"],
      [g.FRAGMENT_SHADER, code],
    ]) {
      const s = g.createShader(type);
      g.shaderSource(s, src);
      g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(s));
      g.attachShader(p, s);
    }
    g.linkProgram(p);
    g.useProgram(p);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.enable(g.SCISSOR_TEST);
    const u = (n) => g.getUniformLocation(p, n);
    window.draw = async (tide, zoom) => {
      g.uniform2f(u("res"), W, H);
      g.uniform2f(u("shift"), 0, 0);
      g.uniform1f(u("zoom"), zoom);
      g.uniform1f(u("tideNow"), tide);
      for (let y = 0; y < H; y += 160)
        for (let x = 0; x < W; x += 160) {
          g.scissor(x, y, 160, 160);
          g.drawArrays(g.TRIANGLES, 0, 3);
          g.readPixels(x, y, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4));
          await new Promise((r) => setTimeout(r));
        }
      return c.toDataURL("image/jpeg", 0.95);
    };
  },
  { code, W, H },
);
for (let i = 0; i < +count; i++) {
  const u = i / (count - 1),
    e = u * u * (3 - 2 * u);
  const url = await page.evaluate(([t, z]) => window.draw(t, z), [-1.2 + 3 * e, 1 + 0.08 * u]);
  writeFileSync(`${dir}/${String(i).padStart(4, "0")}.jpg`, Buffer.from(url.split(",")[1], "base64"));
}
await browser.close();
