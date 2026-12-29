import { parsePack, compose, schema } from '../src/ui-system/behavior/model.ts'
import { evaluate, safe, palette as computePalette } from '../src/ui-system/behavior/values.ts'
import { trajectory } from '../src/ui-system/behavior/motion.ts'
import { importPackage, checkedPackages } from '../src/ui-system/packages.ts'
import { z } from 'zod'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
const p = JSON.parse(
  readFileSync('examples/ui-designs/Declarative.yh-ui.json', 'utf8'),
)
assert.throws(() => checkedPackages([{ ...p, version: 2 }]))
for (const file of ['Motion', 'Violet-1.0.80', 'TG-Desktop-1.0.77', 'TG-Desktop-1.0.84', 'TG-Desktop-1.0.85', 'TG-Desktop-1.0.88']) {
  const manifest = JSON.parse(
    readFileSync('examples/ui-designs/' + file + '.yh-ui.json', 'utf8'),
  )
  const first = checkedPackages([manifest])
  assert.deepEqual(checkedPackages(JSON.parse(JSON.stringify(first))), first)
}
import {
  MOTION_EFFECTS,
  PALETTE_KEYS, PART_STATES, PART_TOKEN,
  STYLE_STATES,
} from '../src/ui-system/schema.ts'
import { UI_SURFACES } from '../src/ui-system/surfaces.ts'
import { tracks } from '../src/ui-system/tracks.ts'
const oldMotion = z.object({
  enabled: z.boolean(),
  duration: z.number(),
  easing: z.string(),
  enter: z.enum(['none', 'fade', 'rise', 'scale']),
  hover: z.boolean(),
  press: z.boolean(),
})
const timing = z.strictObject(
  Object.fromEntries(
    Object.entries(MOTION_EFFECTS).map(([k, values]) => [
      k,
      z
        .strictObject({
          effect: z.enum(values),
          duration: z.number().min(0).max(1000),
          delay: z.number().min(0).max(500),
          amount: z.number().min(0).max(40),
          easing: z.string(),
        })
        .optional(),
    ]),
  ),
)
const motion = z.union([timing, oldMotion])
const target = z.enum(Object.keys(UI_SURFACES)),
  styles = z.record(z.string(), z.string()),
  palette = z.partialRecord(z.enum(PALETTE_KEYS), z.string())
const frame = z.partialRecord(
  z.enum(['x', 'y', 'rotate', 'opacity', 'scale', 'scaleX']),
  z.number(),
)
const track = z.object({
  duration: z.number().min(0).max(1000),
  easing: z.string(),
  frames: z.array(frame).min(2).max(8).optional(),
  hover: frame.optional(),
  press: frame.optional(),
  focus: frame.optional(),
  selected: frame.optional(),
  disabled: frame.optional(),
})
const design = z.object({
  name: z.string().min(1).max(100),
  surfaces: z.partialRecord(target, styles),
  parts:z.array(z.object({
    target:z.union([target,z.string().regex(/^node:[a-zA-Z][\w.:-]{0,119}$/)]),path:z.array(z.string().regex(PART_TOKEN)).max(8).optional(),direct:z.boolean().optional(),
    state:z.enum(PART_STATES).optional(),theme:z.enum(['light','dark']).optional(),
    minWidth:z.int().min(0).max(16384).optional(),maxWidth:z.int().min(0).max(16384).optional(),
    style:styles.optional(),motion:motion.optional()
  })).max(800).optional(),
  layouts: z
    .array(
      z.object({
        name: z.string(),
        id: z.string(),
        nodes: z.record(
          z.string(),
          z
            .object({
              parent: z.string(),
              style: styles,
              compactStyle: styles,
              kind: z.literal('group'),
              label: z.string(),
              motion,
            })
            .partial()
            .loose(),
        ),
      }),
    )
    .max(16),
  defaultLayout: z.string().optional(),
  motion: oldMotion.optional(),
  palette: palette.optional(),
  darkPalette: palette.optional(),
  surfaceMotion: z.partialRecord(target, motion).optional(),
  states: z
    .partialRecord(target, z.partialRecord(z.enum(STYLE_STATES), styles))
    .optional(),
  tracks: z.partialRecord(z.enum(Object.keys(tracks)), track).optional(),
  icons: styles.optional(),
  interactions: z
    .record(z.string(), z.union([z.string(), z.boolean()]))
    .optional(),
  telegram: styles.optional(),
})
const path = z
  .string()
  .regex(/^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^/\\:#?][^\\:#?]*$/)
const spec = z.toJSONSchema(
  schema.extend({
    description: z.string().optional(),
    entry: path.optional(),
    files: styles.optional(),
    design: design.optional(),
    resources: z
      .record(
        z.string(),
        z.union([schema.shape.resources.unwrap().valueType, path]),
      )
      .optional(),
    lotties: z
      .record(
        z.string(),
        z.union([schema.shape.lotties.unwrap().valueType, path]),
      )
      .optional(),
    properties: z
      .record(
        z.string(),
        z.object({
          type: z.enum(['string', 'number', 'color', 'boolean']),
          label: z.string().optional(),
          default: z.union([z.string(), z.number(), z.boolean()]).optional(),
        }),
      )
      .optional(),
    motion: motion.optional(),
    controlMotion: z
      .record(
        z.string(),
        z.object({ label: z.string().optional(), motion: motion.optional() }),
      )
      .optional(),
  }),
  { reused: 'ref' },
)
if (process.argv.includes('--write'))
  writeFileSync(
    'docs/ui-sdk/yh-ui-component.schema.json',
    JSON.stringify(spec, null, 2) + '\n',
  )
assert.deepEqual(
  JSON.parse(readFileSync('docs/ui-sdk/yh-ui-component.schema.json', 'utf8')),
  JSON.parse(JSON.stringify(spec)),
)
assert.equal(compose([p]).moves.appear.type, 'spring')
assert.throws(() => compose([{ ...p, extends: p.id }]))
assert.throws(() =>
  compose([
    { ...p, components: { one: { parent: 'two' }, two: { parent: 'one' } } },
  ]),
)
assert.throws(() =>
  compose([{ ...p, animations: { appear: { parallel: ['appear'] } } }]),
)
assert.throws(() => parsePack({ ...p, version: 3 }))
assert.throws(() => parsePack({ ...p, permissions: [] }))
assert.throws(() =>
  parsePack({
    ...p,
    components: {
      bubble: { style: { background: 'url(https://example.invalid)' } },
    },
  }),
)
assert.throws(() =>
  parsePack({ ...p, resources: { bad: 'data:image/png;base64,eA==' } }),
)
assert.throws(() => parsePack({ ...p, tokens: JSON.parse('{"__proto__":1}') }))
assert.throws(() => parsePack({ ...p, bindings: { invalid: ['eval', '1'] } }))
assert.throws(() => evaluate(['+', ['+', 1, 2], 2], {}, { left: 2 }))
assert.equal(evaluate(['get', 'constructor'], {}), undefined)
assert.equal(evaluate(['if', ['get', 'a'], 0, ['*', 3, 2]], { a: false }), 6)
assert.equal(evaluate(['contrast', '#ffffff'], {}), '#000000')
assert.equal(computePalette('#556677', true, true).surface, '#000000')
assert.equal(safe('image-set("bad")'), '')
assert.equal(trajectory({}).at(-1), 1)
const zip = async (files: any) =>
  importPackage(new File([zipSync(files)], 'test.zip'))
const manifest = strToU8(
  JSON.stringify({ ...p, resources: { icon: 'assets/i.gif' } }),
)
assert.equal(
  checkedPackages([
    await zip({
      'manifest.json': manifest,
      'assets/i.gif': new Uint8Array(
        readFileSync('scripts/ui-fixture/animated.gif'),
      ),
    }),
  ])[0].resources.icon.startsWith('data:image/gif'),
  true,
)
await assert.rejects(zip({ '../manifest.json': manifest }))
await assert.rejects(zip({ 'manifest.json': manifest }))
console.log(
  'PASS UI schema, expressions, composition, resources, ZIP, color and motion',
)
import { plan, sampleAt } from '../src/ui-system/behavior/timeline.ts'
import { candidates } from '../src/ui-system/behavior/gestures.ts'
const frames = [{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }]
const testMotion = { type: 'keyframes', offsets: [0, 0.25, 1], frames }
assert.equal(plan(testMotion).frames[1].offset, 0.25)
for (const offsets of [
  [0, 1],
  [0, 0.2, 0.2],
  [0.1, 0.5, 1],
  [0, 1.01, 1],
])
  assert.throws(() =>
    compose([
      { ...p, animations: { ...p.animations, bad: { ...testMotion, offsets } } },
    ]),
  )
const spring = { type: 'spring', frames: frames.slice(0, 2), duration: 650 }
const old = plan(spring),
  cur = sampleAt(old.samples, old.duration, 0.055)
const next = plan(spring, {}, null, {
  value: 1 - cur.value,
  velocity: -cur.velocity,
})
assert(Math.abs(next.samples[0] + cur.value - 1) < 0.00001)
assert(next.samples[1] < next.samples[0])
const rules = [
  { target: 'inner', event: 'swipe', direction: 'left', priority: 8 },
  { target: 'outer', event: 'swipe', direction: 'right', priority: 2 },
  { target: 'inner', event: 'swipe', direction: 'right', priority: 1 },
]
assert.deepEqual(
  candidates(rules, [{ id: 'inner' }, { id: 'outer' }], 'swipe', {
    direction: 'right',
    distance: 60,
    velocity: 1,
  }).map((c) => c.entry.id),
  ['outer', 'inner'],
)
console.log('PASS offsets, velocity and nested swipe order')
const vector = JSON.parse(
  readFileSync('examples/ui-designs/Motion.yh-ui.json', 'utf8'),
)
const orig = vector.lotties.plane
const withVector = (d) => ({ ...vector, lotties: { plane: d } })
assert.equal(compose([vector]).lotties.plane.layers.length, 1)
assert.throws(() =>
  compose([withVector({ ...orig, assets: [{ p: 'anything.png' }] })]),
)
assert.throws(() =>
  compose([withVector({ ...orig, layers: [{ ...orig.layers[0], ty: 2 }] })]),
)
assert.throws(() => compose([withVector({ ...orig, op: 200000 })]))
assert.equal(
  compose([withVector({ ...orig, segments: [{ time: 0 }] })]).lotties.plane
    .segments,
  undefined,
)
const zipped = await zip({
  'manifest.json': strToU8(JSON.stringify(withVector('plane.json'))),
  'plane.json': strToU8(JSON.stringify(orig)),
})
assert.equal(compose([zipped]).lotties.plane.fr, 60)
console.log('PASS shape-only Lottie validation and ZIP')

const jade = JSON.parse(readFileSync('examples/ui-designs/Ink-Jade-1.0.91.yh-ui.json','utf8'))
const designRoundTrip = checkedPackages([jade])
assert.deepEqual(checkedPackages(JSON.parse(JSON.stringify(designRoundTrip))), designRoundTrip)
for (const bad of [
  {target:'__proto__'}, {target:'node:x"] body'}, {path:['.a,body']},
  {path:['[value]']}, {path:['.a:hover']}, {maxWidth:-1}, {state:'visited'},
  {style:{background:'url(https://invalid.example/)'}}, {minWidth:800,maxWidth:300},
]) {
  const parts = [{target:'workspace',style:{color:'red'},...bad}]
  assert.throws(()=>checkedPackages([{...jade,design:{...jade.design,parts}}]))
}
console.log('PASS scoped parts round trip and invalid inputs')
