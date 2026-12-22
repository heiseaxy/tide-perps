// Draws brand/scene.glsl with the graphics card and saves it as a picture.
//   node brand/render.mjs out.png [width] [height] [zoom] [shiftX] [shiftY] [samples] [tide]
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync } from "node:fs";
const [
  out = "desert.png",
  w = 1280,
  h = 720,
  zoom = 1,
  sx = 0,
  sy = 0,
  aa = 1,
  tide = 0,
] = process.argv.slice(2);
const code = readFileSync(new URL("scene.glsl", import.meta.url), "utf8")
  .replaceAll("AA", String(aa))
  .replaceAll("TIDE", `(${Number(tide).toFixed(2)})`);
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
const data = await page.evaluate(
  async ({ code, w, h, zoom, sx, sy }) => {
    const c = Object.assign(document.createElement("canvas"), {
      width: w,
      height: h,
    });
    const g = c.getContext("webgl2", { preserveDrawingBuffer: true });
    const p = g.createProgram();
    for (const [type, src] of [
      [
        g.VERTEX_SHADER,
        "#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0,1);}",
      ],
      [g.FRAGMENT_SHADER, code],
    ]) {
      const s = g.createShader(type);
      g.shaderSource(s, src);
      g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS))
        throw Error(g.getShaderInfoLog(s));
      g.attachShader(p, s);
    }
    g.linkProgram(p);
    g.useProgram(p);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(
      g.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      g.STATIC_DRAW,
    );
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.uniform2f(g.getUniformLocation(p, "res"), w, h);
    g.uniform2f(g.getUniformLocation(p, "shift"), sx, sy);
    g.uniform1f(g.getUniformLocation(p, "zoom"), zoom);
    g.enable(g.SCISSOR_TEST);
    // Small tiles, so one slow draw never freezes the screen.
    const T = 160,
      px = new Uint8Array(4);
    for (let y = 0; y < h; y += T)
      for (let x = 0; x < w; x += T) {
        g.scissor(x, y, T, T);
        g.drawArrays(g.TRIANGLES, 0, 3);
        g.readPixels(x, y, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
        await new Promise((r) => setTimeout(r));
      }
    return c.toDataURL("image/png");
  },
  { code, w: +w, h: +h, zoom: +zoom, sx: +sx, sy: +sy },
);
writeFileSync(out, Buffer.from(data.split(",")[1], "base64"));
await browser.close();
