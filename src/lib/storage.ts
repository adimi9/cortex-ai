// @ts-ignore
import sanitizeFilename from "sanitize-filename";
import z from "zod";
import { AwsClient } from "aws4fetch";

export const storageTypeSchema = z.enum(["pdfs", "recordings", "pdf-images", "images"]);
export type StorageType = z.infer<typeof storageTypeSchema>;

type R2Bucket = {
  put: (key: string, value: ReadableStream | ArrayBuffer | ArrayBufferView | string | null, options?: { httpMetadata?: Record<string, unknown> }) => Promise<unknown>;
  delete: (key: string) => Promise<unknown>;
  list: (options: { prefix?: string; cursor?: string; limit?: number }) => Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>;
  get: (key: string, options?: Record<string, unknown>) => Promise<{ body: ReadableStream | null } | null>;
};

// Lazy getter — only resolved inside a Cloudflare Workers request context
const getBucket = (): R2Bucket => {
  // @ts-ignore
  const { env } = globalThis.__cloudflare_workers_env__ ?? require("cloudflare:workers");
  return env.BUCKET;
};

export const getObjectKey = ({ type, userId, filename, subfolders }: { type: StorageType; userId: string; filename: string; subfolders?: string[] }) => {
  const safeFilename = sanitizeFilename(filename);
  return [type, userId, ...(subfolders ?? []), safeFilename].join("/");
};

export const removeFileFromStorage = async ({ type, userId, filename }: { type: StorageType; userId: string; filename: string }) => {
  await getBucket().delete(getObjectKey({ type, userId, filename }));
};

export const removeFolderFromStorage = async ({ type, userId, subfolders }: { type: StorageType; userId: string; subfolders?: string[] }) => {
  const prefix = `${[type, userId, ...(subfolders ?? [])].join("/")}/`;
  let cursor: string | undefined;
  do {
    const res = await getBucket().list({ prefix, cursor, limit: 1000 });
    const objects = (res?.objects ?? []) as { key: string }[];
    if (!objects.length) break;
    await Promise.all(objects.map((obj) => getBucket().delete(obj.key)));
    cursor = res.truncated ? res.cursor : undefined;
  } while (cursor);
};

export const getFileFromStorage = async ({ type, userId, filename, subfolders }: { type: StorageType; userId: string; filename: string; subfolders?: string[] }) => {
  const object = await getBucket().get(getObjectKey({ type, userId, filename, subfolders }));
  return object?.body ?? null;
};

export type UploadFileItem = { type: StorageType; filename: string; file: File; subfolders?: string[] };

export const uploadFilesToStorage = async ({ userId, files }: { userId: string; files: UploadFileItem[] }) => {
  await Promise.all(
    files.map(async ({ type, filename, file, subfolders }) => {
      const key = getObjectKey({ type, userId, filename, subfolders });
      await getBucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
    }),
  );
};

// Presign — works in both Node (dev) and Workers (prod) as long as env vars exist
const getR2Client = () => {
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) throw new Error("R2 credentials missing");
  return new AwsClient({ service: "s3", region: "auto", accessKeyId, secretAccessKey });
};

export const presignUrl = async ({ key, method, contentType, expiresIn = 3600 }: { key: string; method: "GET" | "PUT"; contentType?: string; expiresIn?: number }): Promise<string> => {
  const accountId = process.env.R2_ACCOUNT_ID;
  const bucketName = process.env.R2_BUCKET_NAME;
  if (!accountId || !bucketName) throw new Error("R2 account config missing");

  const headers: Record<string, string> = {};
  if (contentType) headers["Content-Type"] = contentType;

  const signedRequest = await getR2Client().sign(
    new Request(`https://${accountId}.r2.cloudflarestorage.com/${bucketName}/${key}?X-Amz-Expires=${expiresIn}`, { method, headers }),
    { aws: { signQuery: true } },
  );
  return signedRequest.url.toString();
};