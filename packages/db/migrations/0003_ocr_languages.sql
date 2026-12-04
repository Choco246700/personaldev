CREATE TABLE "worker_status" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "languages" text[];--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "ocr_languages" text;