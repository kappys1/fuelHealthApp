CREATE TABLE "body_measure_sites" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "body_measure_sites_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "body_measurements" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "body_measurements_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"date" date NOT NULL,
	"source" text NOT NULL,
	"site_id" integer NOT NULL,
	"value_cm" real NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "body_measurements_date_source_site_unique" UNIQUE("date","source","site_id"),
	CONSTRAINT "body_measurements_source_check" CHECK ("body_measurements"."source" in ('propia', 'nutricionista'))
);
--> statement-breakpoint
ALTER TABLE "body_measurements" ADD CONSTRAINT "body_measurements_site_id_body_measure_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."body_measure_sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- F30 · semilla de los tres puntos por defecto. Idempotente: solo si la tabla está vacía.
INSERT INTO "body_measure_sites" ("name", "sort")
SELECT v.name, v.sort
FROM (VALUES ('Cintura (ombligo)', 0), ('Brazo (relajado, punto medio)', 1), ('Muslo (punto medio)', 2)) AS v(name, sort)
WHERE NOT EXISTS (SELECT 1 FROM "body_measure_sites");
