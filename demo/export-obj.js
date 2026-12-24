/**
 * @module ExportObj
 * Saves a mesh as a Wavefront OBJ file.
 */

/** Time for the browser to start the download before its data is released, in ms. */
const RELEASE_DELAY = 5000;

/**
 * @param {string} label - Becomes the file name.
 * @param {string} unit - Unit of the positions, noted in the file.
 * @param {ArrayLike<number>} positions
 * @param {Uint32Array} indices
 */
export function exportObj(label, unit, positions, indices) {
  const rows = [`# ${label} (${unit})`];
  for (let i = 0; i < positions.length; i += 3) rows.push(`v ${positions[i]} ${positions[i + 1]} ${positions[i + 2]}`);
  // OBJ counts points from 1.
  for (let i = 0; i < indices.length; i += 3)
    rows.push(`f ${1 + indices[i]} ${1 + indices[i + 1]} ${1 + indices[i + 2]}`);
  const link = document.createElement('a');
  link.download = label.replace(/[^a-z0-9]+/gi, '-') + '.obj';
  link.href = URL.createObjectURL(new Blob([rows.join('\n') + '\n'], { type: 'text/plain' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), RELEASE_DELAY);
}
