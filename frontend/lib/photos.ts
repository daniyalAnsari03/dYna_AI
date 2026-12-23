/** Photos the user adds to a message (specs/chat-images.md in the service). */

export type Photo = { name: string; url: string };

export const MAX_PHOTOS = 4;
/** longest side that is sent */
const MAX_SIDE = 1568;
/** so that four of them fit in one request to the host */
const MAX_BYTES = 750_000;

/** The same picture, small enough to send, as a JPEG data address. */
export async function readPhoto(file: File): Promise<Photo> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    let side = MAX_SIDE;
    let quality = 0.86;
    for (;;) {
      const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no canvas");
      // a transparent picture gets a white page, not a black one
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", quality);
      if (photoData(url).length * 0.75 <= MAX_BYTES || side <= 640) return { name: file.name || "photo.jpg", url };
      side = Math.round(side * 0.85);
      quality = Math.max(0.6, quality - 0.08);
    }
  } finally {
    URL.revokeObjectURL(source);
  }
}

/** The base64 part of a data address. */
export const photoData = (url: string): string => url.slice(url.indexOf(",") + 1);
