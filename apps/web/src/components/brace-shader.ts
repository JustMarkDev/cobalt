/** Brace's body drawn by the GPU: a ball of molten cobalt whose colour runs
 * from cold blue to white-hot, whose surface shimmers while it is hot, and
 * which can melt into a puddle and pull itself back together. The face is
 * not drawn here: it stays an SVG laid over the canvas.
 *
 * Coordinates match the SVG of `Brace`: viewBox -95 -100 190 200, y down,
 * the ball centred at 0,0 with a radius of 50. Loaded only by the landing
 * page, on its own chunk. */

const VIEW = { x: -95, y: -100, w: 190, h: 200 }

const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const fragment = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec4 uView;
uniform float uTime;
uniform float uTemp;
uniform float uMelt;
out vec4 color;

const float R = 50.0;

vec3 ramp(vec3 c[5], float s[5], float t) {
  vec3 r = c[0];
  for (int i = 1; i < 5; i++) r = mix(r, c[i], smoothstep(s[i - 1], s[i], t));
  return r;
}

// The SVG's radial gradients, one per temperature (cold, hot, white).
vec3 palette(float t, float temp) {
  vec3 cold[5] = vec3[5](vec3(.827, .867, 1.), vec3(.561, .659, 1.), vec3(.180, .357, 1.), vec3(0., .278, .671), vec3(0., .122, .361));
  float coldS[5] = float[5](0., .22, .5, .84, 1.);
  vec3 hot[5] = vec3[5](vec3(1., .906, .627), vec3(1., .761, .235), vec3(1., .353, .122), vec3(0., .278, .671), vec3(0., .188, .478));
  float hotS[5] = float[5](0., .2, .46, .82, 1.);
  vec3 white[5] = vec3[5](vec3(1., .973, .882), vec3(1., .761, .235), vec3(1., .353, .122), vec3(0., .278, .671), vec3(0., .188, .478));
  float whiteS[5] = float[5](0., .28, .56, .88, 1.);
  vec3 c = ramp(cold, coldS, t);
  vec3 h = ramp(hot, hotS, t);
  vec3 w = ramp(white, whiteS, t);
  if (temp >= 1.0) return mix(h, w, temp - 1.0);
  // Cooling: the glowing core shrinks and fades into the cold metal, rather
  // than the two colours mixing into grey.
  float k = mix(0.3, 1.0, temp);
  float g = (1.0 - smoothstep(0.5, 0.95, t / k)) * smoothstep(0.0, 0.6, temp);
  g = mix(g, 1.0, smoothstep(0.8, 1.0, temp));
  return mix(c, ramp(hot, hotS, t / k), g);
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// The ball, flattened about its bottom as it melts.
vec2 local(vec2 p) {
  vec2 s = vec2(1.0 + 0.7 * uMelt, 1.0 - 0.72 * uMelt);
  return vec2(p.x / s.x, (p.y - R) / s.y + R);
}

float scene(vec2 p) {
  vec2 s = vec2(1.0 + 0.7 * uMelt, 1.0 - 0.72 * uMelt);
  float d = (length(local(p)) - R) * min(s.x, s.y);
  float heat = max(uTemp - 1.0, 0.0);
  d += (noise(p * 0.09 + vec2(0.0, uTime * 0.9)) - 0.5) * (1.4 * heat + 7.0 * uMelt);
  if (uMelt > 0.001) {
    vec3 drops[3] = vec3[3](vec3(-30.0, 22.0, 0.0), vec3(4.0, 13.0, 2.1), vec3(31.0, 30.0, 4.2));
    for (int i = 0; i < 3; i++) {
      vec2 c = vec2(drops[i].x * (1.0 + 0.3 * uMelt), R - 8.0 + drops[i].y * uMelt + sin(uTime * 3.0 + drops[i].z) * 1.5 * uMelt);
      d = smin(d, length(p - c) - 8.0 * uMelt, 9.0);
    }
    vec2 e = vec2(R * (0.5 + 0.8 * uMelt), 11.0 * uMelt + 0.01);
    d = smin(d, (length((p - vec2(0.0, R - 3.0)) / e) - 1.0) * min(e.x, e.y), 12.0);
  }
  return d;
}

// Height of the surface over the plane: a sphere's, squashed as it melts.
float height(vec2 p) {
  float d = min(scene(p), 0.0);
  return sqrt(max(-d * (2.0 * R + d), 0.0)) * (1.0 - 0.75 * uMelt);
}

void main() {
  // Fit the view box inside the canvas, like the SVG's xMidYMid meet.
  float px = max(uView.z / uRes.x, uView.w / uRes.y);
  vec2 mid = uView.xy + uView.zw * 0.5;
  vec2 f = gl_FragCoord.xy - uRes * 0.5;
  vec2 p = mid + vec2(f.x, -f.y) * px;
  vec2 uv = gl_FragCoord.xy / uRes;
  float edge = smoothstep(0.0, 0.18, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  float d = scene(p);
  float heat = clamp(uTemp - 1.0, 0.0, 1.0);

  // A soft glow around her, stronger the hotter she is.
  float glow = exp(-max(d, 0.0) / 16.0) * (0.06 + 0.22 * heat) * smoothstep(0.0, 1.0, uTemp) * edge;
  vec4 outside = vec4(vec3(1.0, 0.353, 0.122) * glow, glow);

  float a = clamp(0.5 - d / px, 0.0, 1.0);
  if (a <= 0.0) {
    color = outside + vec4(vec3((hash(gl_FragCoord.xy) - 0.5) / 255.0), 0.0) * outside.a;
    return;
  }

  vec2 q = local(p);
  float t = length(q - vec2(-10.0, -14.0)) / 70.0;
  t = min(t, mix(1.0, 0.62, uMelt));
  vec3 col = palette(t, uTemp);

  // The molten surface flows slowly while she is hot.
  float flow = fbm(q * 0.05 + vec2(uTime * 0.05, -uTime * 0.12));
  col += vec3(1.0, 0.55, 0.2) * (flow - 0.45) * (0.10 + 0.22 * heat) * smoothstep(0.4, 1.0, uTemp) * (1.0 - t);

  float e = 1.2;
  vec3 n = normalize(vec3(height(p - vec2(e, 0.0)) - height(p + vec2(e, 0.0)),
                          height(p - vec2(0.0, e)) - height(p + vec2(0.0, e)), 2.0 * e));
  float rim = smoothstep(0.55, 0.0, n.z);
  col = mix(col, vec3(0.0, 0.102, 0.302), rim * (uTemp < 1.0 ? 0.5 : 0.4) * (1.0 - 0.6 * heat));
  vec3 h1 = normalize(vec3(-0.34, -0.42, 0.84));
  vec3 h2 = normalize(vec3(-0.10, -0.56, 0.82));
  float spec = pow(max(dot(n, h1), 0.0), 70.0) * mix(0.55, 0.7, step(uTemp, 0.5))
             + pow(max(dot(n, h2), 0.0), 500.0) * 0.6;
  col = mix(col, vec3(1.0), clamp(spec, 0.0, 1.0));

  color = vec4(col, 1.0) * a + outside * (1.0 - a);
  // Dither, so the glow fades out without steps.
  color.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0 * color.a;
}`

export type BraceUniforms = { time: number; temp: number; melt: number }

export type BraceRenderer = {
  draw: (u: BraceUniforms) => void
  resize: (width: number, height: number) => void
  dispose: () => void
}

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const s = gl.createShader(type)
  if (!s) return null
  gl.shaderSource(s, source)
  gl.compileShader(s)
  if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s
  console.warn(gl.getShaderInfoLog(s))
  gl.deleteShader(s)
  return null
}

/** Null when the browser has no WebGL2 or the shader does not build: the
 * caller keeps the SVG ball then. */
export function createBraceRenderer(
  canvas: HTMLCanvasElement,
): BraceRenderer | null {
  const gl = canvas.getContext('webgl2', {
    premultipliedAlpha: true,
    antialias: false,
    alpha: true,
  })
  if (!gl) return null
  const vs = compile(gl, gl.VERTEX_SHADER, vertex)
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragment)
  if (!vs || !fs) return null
  const program = gl.createProgram()
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  const at = (name: string) => gl.getUniformLocation(program, name)
  const res = at('uRes')
  const time = at('uTime')
  const temp = at('uTemp')
  const melt = at('uMelt')
  gl.uniform4f(at('uView'), VIEW.x, VIEW.y, VIEW.w, VIEW.h)
  gl.clearColor(0, 0, 0, 0)

  return {
    resize(width, height) {
      // Drawn at two pixels per CSS pixel at least: the browser scales it
      // down, which smooths edges and highlights.
      const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3)
      canvas.width = Math.max(1, Math.round(width * dpr))
      canvas.height = Math.max(1, Math.round(height * dpr))
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(res, canvas.width, canvas.height)
    },
    draw(u) {
      gl.uniform1f(time, u.time)
      gl.uniform1f(temp, u.temp)
      gl.uniform1f(melt, u.melt)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    },
  }
}
