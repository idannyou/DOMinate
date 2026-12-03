const encode = (canvas, type, quality) => new Promise((resolve, reject) => {
  canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('This picture could not be compressed.')), type, quality);
});
async function scaled(image, edge, type, quality) {
  const ratio = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
  try {
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let blob = await encode(canvas, type, quality);
    if (!['image/webp', 'image/jpeg'].includes(blob.type)) blob = await encode(canvas, 'image/jpeg', quality);
    if (edge > 240 && blob.size > 300 * 1024) blob = await encode(canvas, blob.type, .74);
    return { blob, width: canvas.width, height: canvas.height };
  } finally { canvas.width = canvas.height = 1; }
}
export async function processImage(file) {
  if (!file.size || file.size > 48 * 1024 * 1024) throw new Error('Choose a picture smaller than 48 MB.');
  if (file.type === 'image/svg+xml' || (file.type && !file.type.startsWith('image/') && !/\.hei[cf]$/i.test(file.name))) {
    throw new Error('Choose a photo or screenshot.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { throw new Error('This picture could not be opened. Try a JPEG, PNG or WebP copy.'); }
    const result = await scaled(image, 1600, 'image/webp', .85);
    const thumb = await scaled(image, 240, result.blob.type, .78);
    return { ...result, thumbnail: thumb.blob, size: result.blob.size, mimeType: result.blob.type };
  } finally { URL.revokeObjectURL(url); }
}
