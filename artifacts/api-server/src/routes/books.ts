import { Router, type IRouter } from "express";
import { db, booksTable } from "@workspace/db";
import { eq, ilike, and, sql } from "drizzle-orm";
import multer from "multer";
import { join, extname } from "path";
import { mkdirSync, existsSync, createReadStream } from "fs";
import { randomUUID } from "crypto";
import {
  GetBooksResponse,
  GetBookResponse,
  DeleteBookResponse,
  ProcessBookResponse,
} from "@workspace/api-zod";
import { requireAuth, requireAdmin, type AuthRequest } from "../lib/auth";
import mammoth from "mammoth";
import { objectStorageClient } from "../lib/objectStorage";
import {
  useR2,
  uploadToR2,
  downloadFromR2,
  streamFromR2,
  deleteFromR2,
} from "../lib/r2";

// Storage priority: R2 (Cloudflare) > GCS (Replit) > local disk
const BUCKET_ID = process.env.DEFAULT_OBJECT_STORAGE_BUCKET_ID || "";
const useGCS = !useR2 && !!BUCKET_ID;

const UPLOAD_DIR = process.env.UPLOAD_DIR || join(process.cwd(), "uploads");
mkdirSync(UPLOAD_DIR, { recursive: true });

const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};

const MIME_TYPES_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
};

function getBucket() {
  return objectStorageClient.bucket(BUCKET_ID);
}

async function uploadFile(buffer: Buffer, filename: string, ext: string): Promise<void> {
  const mimeType = MIME_TYPES[ext] || "application/octet-stream";
  if (useR2) {
    await uploadToR2(buffer, `books/${filename}`, mimeType);
  } else if (useGCS) {
    const file = getBucket().file(`books/${filename}`);
    await file.save(buffer, { contentType: mimeType, resumable: false });
  } else {
    const { writeFileSync } = await import("fs");
    writeFileSync(join(UPLOAD_DIR, filename), buffer);
  }
}

async function downloadFile(filename: string): Promise<Buffer | null> {
  if (useR2) {
    return downloadFromR2(`books/${filename}`);
  }
  if (useGCS) {
    try {
      const file = getBucket().file(`books/${filename}`);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [contents] = await file.download();
      return contents;
    } catch {
      return null;
    }
  }
  const localPath = join(UPLOAD_DIR, filename);
  if (existsSync(localPath)) {
    const { readFileSync } = await import("fs");
    return readFileSync(localPath);
  }
  return null;
}

async function streamFile(filename: string, res: any): Promise<boolean> {
  const ext = extname(filename).toLowerCase();
  const contentType = MIME_TYPES_EXT[ext] || "application/octet-stream";

  if (useR2) {
    return streamFromR2(`books/${filename}`, res, contentType);
  }
  if (useGCS) {
    try {
      const file = getBucket().file(`books/${filename}`);
      const [exists] = await file.exists();
      if (!exists) return false;
      res.setHeader("Content-Type", contentType);
      res.setHeader("Access-Control-Allow-Origin", "*");
      file.createReadStream().pipe(res);
      return true;
    } catch {
      return false;
    }
  }
  const filePath = join(UPLOAD_DIR, filename);
  if (!existsSync(filePath)) return false;
  res.setHeader("Content-Type", contentType);
  res.setHeader("Access-Control-Allow-Origin", "*");
  createReadStream(filePath).pipe(res);
  return true;
}

async function deleteFile(filename: string): Promise<void> {
  if (useR2) {
    await deleteFromR2(`books/${filename}`);
  } else if (useGCS) {
    try {
      await getBucket().file(`books/${filename}`).delete();
    } catch { /* ignore */ }
  } else {
    const { unlinkSync } = await import("fs");
    try { unlinkSync(join(UPLOAD_DIR, filename)); } catch { /* ignore */ }
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const allowed = [".pdf", ".docx", ".txt"];
    const ext = extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF, DOCX, and TXT files are allowed"));
    }
  },
  limits: { fileSize: 50 * 1024 * 1024 },
});

const router: IRouter = Router();

router.get("/books", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const { category, search } = req.query as { category?: string; search?: string };

  const conditions = [];
  if (category) conditions.push(eq(booksTable.category, category));
  if (search) conditions.push(ilike(booksTable.title, `%${search}%`));

  const books = conditions.length > 0
    ? await db.select().from(booksTable).where(and(...conditions)).orderBy(booksTable.createdAt)
    : await db.select().from(booksTable).orderBy(booksTable.createdAt);

  res.json(GetBooksResponse.parse(books.map(b => ({
    id: b.id,
    title: b.title,
    author: b.author ?? null,
    description: b.description ?? null,
    category: b.category ?? null,
    fileUrl: b.fileUrl,
    fileType: b.fileType,
    processed: b.processed,
    pageCount: b.pageCount ?? null,
    createdAt: b.createdAt.toISOString(),
  }))));
});

router.get("/books/:id", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid book ID" }); return; }

  const [book] = await db.select().from(booksTable).where(eq(booksTable.id, id));
  if (!book) { res.status(404).json({ error: "Book not found" }); return; }

  res.json(GetBookResponse.parse({
    id: book.id,
    title: book.title,
    author: book.author ?? null,
    description: book.description ?? null,
    category: book.category ?? null,
    fileUrl: book.fileUrl,
    fileType: book.fileType,
    processed: book.processed,
    pageCount: book.pageCount ?? null,
    createdAt: book.createdAt.toISOString(),
  }));
});

router.get("/books/:id/content", requireAuth, async (req: AuthRequest, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid book ID" }); return; }

  const [book] = await db.select().from(booksTable).where(eq(booksTable.id, id));
  if (!book) { res.status(404).json({ error: "Book not found" }); return; }

  const filename = book.fileUrl.replace("/api/files/", "");

  try {
    const buffer = await downloadFile(filename);
    if (!buffer) {
      res.json({ content: null, fileType: book.fileType });
      return;
    }
    if (book.fileType === "txt") {
      res.json({ content: buffer.toString("utf-8"), fileType: "txt" });
    } else if (book.fileType === "docx") {
      const result = await mammoth.extractRawText({ buffer });
      res.json({ content: result.value, fileType: "docx" });
    } else {
      res.json({ content: null, fileType: book.fileType });
    }
  } catch {
    res.status(500).json({ error: "Failed to extract content" });
  }
});

router.post("/books/upload", requireAdmin, upload.single("file"), async (req: AuthRequest, res): Promise<void> => {
  if (!req.file) { res.status(400).json({ error: "File is required" }); return; }

  const { title, author, description, category } = req.body as {
    title?: string; author?: string; description?: string; category?: string;
  };

  if (!title) { res.status(400).json({ error: "Title is required" }); return; }

  const ext = extname(req.file.originalname).toLowerCase().slice(1) as "pdf" | "docx" | "txt";
  const uuid = randomUUID();
  const filename = `${uuid}.${ext}`;
  const fileUrl = `/api/files/${filename}`;

  await uploadFile(req.file.buffer, filename, ext);

  const [book] = await db.insert(booksTable).values({
    title,
    author: author || null,
    description: description || null,
    category: category || null,
    fileUrl,
    fileType: ext,
  }).returning();

  res.status(201).json({
    id: book.id,
    title: book.title,
    author: book.author ?? null,
    description: book.description ?? null,
    category: book.category ?? null,
    fileUrl: book.fileUrl,
    fileType: book.fileType,
    processed: book.processed,
    pageCount: book.pageCount ?? null,
    createdAt: book.createdAt.toISOString(),
  });
});

router.delete("/books/:id", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid book ID" }); return; }

  const [book] = await db.delete(booksTable).where(eq(booksTable.id, id)).returning();
  if (!book) { res.status(404).json({ error: "Book not found" }); return; }

  // Also delete the file from storage
  const filename = book.fileUrl.replace("/api/files/", "");
  await deleteFile(filename);

  res.json(DeleteBookResponse.parse({ message: "Book deleted successfully" }));
});

router.post("/books/:id/process", requireAdmin, async (req: AuthRequest, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid book ID" }); return; }

  const [book] = await db.select().from(booksTable).where(eq(booksTable.id, id));
  if (!book) { res.status(404).json({ error: "Book not found" }); return; }

  await db.update(booksTable).set({ processed: true }).where(eq(booksTable.id, id));
  res.json(ProcessBookResponse.parse({ message: "Document processing started" }));
});

router.get("/categories", requireAuth, async (_req, res): Promise<void> => {
  const results = await db
    .select({
      name: booksTable.category,
      count: sql<number>`count(*)::int`,
    })
    .from(booksTable)
    .where(sql`${booksTable.category} IS NOT NULL`)
    .groupBy(booksTable.category);

  res.json(results.filter(r => r.name !== null).map(r => ({ name: r.name!, count: r.count })));
});

router.get("/files/:filename", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.filename) ? req.params.filename[0] : req.params.filename;
  const served = await streamFile(raw, res);
  if (!served) {
    res.status(404).json({ error: "File not found" });
  }
});

export default router;
