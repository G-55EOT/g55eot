const data = new WeakMap();
const MAGIC = { png: "89504e47", jpg: "ffd8ff", gif: "47494638", webp: "52494646" };

exports.parse = async (body, type) => {
  const parsed = await new Response(body, { headers: { "content-type": type } }).formData();
  const form = new Map(), files = new Map();
  for (const [key, value] of parsed) {
    if (typeof value === "string") { form.set(key, value); continue; }
    const info = new Map([["name", value.name], ["size", value.size]]);
    data.set(info, Buffer.from(await value.arrayBuffer()));
    files.set(key, info);
  }
  return { form, files };
};

// Only files received by a page can be saved, and pictures must really be pictures
exports.dataOf = (upload) => {
  const bytes = data.get(upload);
  if (!bytes) throw new Error("Not an uploaded file");
  const ext = String(upload.get("name")).split(".").pop().toLowerCase().replace("jpeg", "jpg");
  if (MAGIC[ext] && !bytes.toString("hex", 0, 4).startsWith(MAGIC[ext])) throw new Error("This is not a real picture");
  return bytes;
};
