// A page can choose its status code and a few safe headers
const answers = new WeakMap();
const TYPES = ["text/plain", "text/html", "text/csv", "application/json"];

exports.make = (body, status = 200, headers = new Map()) => {
  if (!Number.isInteger(status) || status < 200 || status > 599 || (status >= 300 && status < 400)) throw new Error("Bad status code");
  if (!(headers instanceof Map)) throw new Error("Headers must be a dictionary");
  let type = "text/html; charset=utf-8";
  const list = [];
  for (const [key, value] of headers) {
    const name = key.toLowerCase(), v = String(value);
    if (v.length > 500 || /[^\t\x20-\x7e]/.test(v)) throw new Error("Bad header value");
    if (name === "content-type") {
      if (!TYPES.includes(v)) throw new Error("Content type must be: " + TYPES.join(", "));
      type = v + "; charset=utf-8";
    } else if (/^(x-[a-z0-9-]+|cache-control|content-language)$/.test(name) && name !== "x-content-type-options") list.push([name, v]);
    else throw new Error("Header not allowed: " + key);
  }
  const answer = new Map([["status", status], ["body", body]]);
  answers.set(answer, { status, body, type, headers: list });
  return answer;
};
exports.get = (value) => answers.get(value);
