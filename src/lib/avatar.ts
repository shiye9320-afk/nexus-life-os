/**
 * 头像图片前端处理工具：
 * - 自动按短边居中裁切为 1:1 正方形并缩放至 256×256；
 * - 优先压缩为轻量 WebP（约 12~25 KB），不支持时自动回退 JPEG，绝不撑爆本地存储。
 */
export async function processAvatarFile(file: File, targetSize = 256): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  const hasImageExt = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '');
  if (mime && !mime.startsWith('image/') && mime !== 'application/octet-stream' && !hasImageExt) {
    throw new Error('请选择图片格式文件（JPG / PNG / WebP 等）');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('图片超过 20 MB，请换一张小一点的照片');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取该图片，请换一张重试'));
      el.src = objectUrl;
    });

    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) {
      throw new Error('图片尺寸异常，请重新选择');
    }

    const side = Math.min(sw, sh);
    const sx = Math.floor((sw - side) / 2);
    const sy = Math.floor((sh - side) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('当前环境不支持画布压缩');
    }

    // 铺纯白底防止透明 PNG 导出 JPEG 时出现黑底
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    let dataUrl = '';
    try {
      const webp = canvas.toDataURL('image/webp', 0.84);
      if (webp.startsWith('data:image/webp')) {
        dataUrl = webp;
      }
    } catch {
      // 忽略旧环境 WebP 编码不支持
    }
    if (!dataUrl) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    }
    if (!dataUrl || dataUrl.length < 64) {
      throw new Error('头像压缩失败，请重试');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
