import { AwsClient } from "aws4fetch";

export function photoStorage(requestUrl: string) {
  let endpoint: string;
  let bucket: string;
  let accessKeyId: string;
  let secretAccessKey: string;
  if (import.meta.env.DEV) {
    const url = new URL(requestUrl);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      throw new Error("Local photo storage requires a loopback address");
    endpoint = `${url.origin}/cdn-cgi/local/r2/s3`;
    bucket = "biz-browse-local-only";
    accessKeyId = "local-photo-access";
    secretAccessKey = "local-photo-secret";
  } else {
    endpoint = process.env.PHOTO_S3_ENDPOINT ?? "";
    bucket = process.env.PHOTO_S3_BUCKET ?? "";
    accessKeyId = process.env.PHOTO_S3_ACCESS_KEY_ID ?? "";
    secretAccessKey = process.env.PHOTO_S3_SECRET_ACCESS_KEY ?? "";
    if (
      !endpoint ||
      !bucket ||
      !accessKeyId ||
      !secretAccessKey ||
      new URL(endpoint).protocol !== "https:"
    )
      throw new Error("Photo storage is not configured");
  }
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: "s3",
    region: "auto",
    retries: 0,
  });
  const objectUrl = (key: string) =>
    `${endpoint.replace(/\/$/, "")}/${encodeURIComponent(bucket)}/${key.split("/").map(encodeURIComponent).join("/")}`;
  return { client, objectUrl, bucket, secretAccessKey };
}

export async function signUploadToken(payload: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)),
  );
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyUploadToken(payload: string, signature: string, secret: string) {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = new Uint8Array(signature.match(/../g)!.map((byte) => parseInt(byte, 16)));
  return crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(payload));
}
