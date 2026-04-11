ALTER TABLE "publications"
ADD COLUMN "title_snapshot" varchar(255);

ALTER TABLE "publications"
ADD COLUMN "body_snapshot" text;

UPDATE "publications" AS p
SET
  "title_snapshot" = v."title",
  "body_snapshot" = v."body"
FROM "variants" AS v
WHERE v."id" = p."variant_id";

ALTER TABLE "publications"
ALTER COLUMN "body_snapshot" SET NOT NULL;
