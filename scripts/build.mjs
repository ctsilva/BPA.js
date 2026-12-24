/**
 * @module BuildDemo
 * Writes the demo as one HTML file that contains its code, styles and point clouds.
 *
 * The page gets the globals `samples` and `workerSource`. `demo/sample.js` decodes the
 * samples, so the fields of `encodeSample` must match it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { bunny, sphere } from '../fixtures/clouds.js';
import { rawBunny } from '../fixtures/scans.js';
import { crop } from './survey.mjs';

const BUNNY_FILE = '../BPA.jl/data/bunny/reconstruction/bun_zipper.off';
const SURVEY_DIRECTORY = process.env.POINT_CLOUDS || join(homedir(), 'data/pointclouds');
const OUTPUT = 'dist/bpa.html';
const SPHERE_POINTS = 12000;
const MILLIMETERS_PER_METER = 1000;

/** Crops at panorama locations of FIELDViewR: the origin in US survey feet, and the half
 * width and voxel size in meters. */
const SURVEYS = [
  { name: 'VLX-001', origin: [642813.3542, 1446138.347, 340.2], halfWidth: 11, cellSize: 0.085 },
  { name: 'MX50-002', origin: [641943.7981, 1445371.128, 356.4789], halfWidth: 14, cellSize: 0.11 },
];
/** Ball radius for a survey, relative to its voxel size. */
const RADIUS_PER_CELL = 1.6;

/** Load a development dependency from here, or from the sibling checkout that has them. */
function dependency(name) {
  const require = createRequire(import.meta.url);
  return require(require.resolve(name, { paths: [process.cwd(), '../autark-pointcloud'] }));
}

/** `radius` is the suggested ball radius in `unit`. Range scans use 'mm', but store their
 * positions in meters. */
function encodeSample({ positions, normals, colors, ...rest }) {
  console.log(rest.label, positions.length / 3, 'points');
  const encode = (array) => array && Buffer.from(array.buffer).toString('base64');
  return {
    ...rest,
    double: positions instanceof Float64Array,
    positions: encode(positions),
    normals: encode(normals),
    colors: encode(colors),
  };
}

/** Every sample whose data is available. The sphere always is. */
async function collectSamples() {
  const samples = [];
  if (existsSync(BUNNY_FILE)) {
    const [positions, normals, radii] = bunny(readFileSync(BUNNY_FILE, 'utf8'));
    const radius = radii[0] * MILLIMETERS_PER_METER;
    samples.push({ label: 'Stanford bunny', unit: 'mm', radius, positions, normals, secondPass: true });
  }
  const raw = rawBunny();
  if (raw) {
    const { points: positions, normals, scans } = raw;
    const radius = raw.radius * MILLIMETERS_PER_METER;
    samples.push({ label: 'Stanford bunny · raw scans', unit: 'mm', radius, positions, normals, scans });
  }
  for (const { name, ...region } of SURVEYS) {
    const file = join(SURVEY_DIRECTORY, name + '.copc.laz');
    if (!existsSync(file)) continue;
    const { positions, colors } = crop(file, await dependency('laz-perf').create(), region);
    const radius = region.cellSize * RADIUS_PER_CELL;
    samples.push({ label: 'FIELDViewR · ' + name, unit: 'm', radius, positions, colors });
  }
  const [positions, normals, radius] = sphere(SPHERE_POINTS);
  samples.push({ label: 'Fibonacci sphere', unit: 'units', radius, positions, normals });
  return samples.map(encodeSample);
}

async function bundle(input) {
  const { rolldown } = dependency('rolldown');
  const build = await rolldown({ input, moduleTypes: { '.wgsl': 'text' } });
  try {
    return (await build.generate({ format: 'iife' })).output[0].code;
  } finally {
    await build.close();
  }
}

const samples = JSON.stringify(await collectSamples());
const workerSource = JSON.stringify(await bundle('demo/worker.js'));
const main = await bundle('demo/main.js');
const script = `const samples=${samples},workerSource=${workerSource};\n${main}`
  // Keep the HTML parser from ending the script early.
  .replaceAll('</script', '<\\/script');
// The replacements are functions, because `$` has a meaning in replacement strings.
const html = readFileSync('demo/index.html', 'utf8')
  .replace('/*STYLE*/', () => readFileSync('demo/style.css', 'utf8'))
  .replace('/*SCRIPT*/', () => script);
mkdirSync('dist', { recursive: true });
writeFileSync(OUTPUT, html);
