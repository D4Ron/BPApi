-- Tenders ("appels d'offres") are removed from the product, with the planned tender-responses module.
-- Clean up rows that point at them first, so the narrower checks below cannot fail.
DELETE FROM "content_placements" WHERE "content_type" = 'tender';--> statement-breakpoint
DELETE FROM "sections" WHERE "type" = 'tenders';--> statement-breakpoint
DELETE FROM "site_modules" WHERE "module_key" IN ('tenders', 'tender-responses');--> statement-breakpoint
DELETE FROM "legacy_ids" WHERE "content_type" = 'tender';--> statement-breakpoint
DROP TABLE "tender_translations" CASCADE;--> statement-breakpoint
DROP TABLE "tenders" CASCADE;--> statement-breakpoint
ALTER TABLE "content_placements" DROP CONSTRAINT "content_placements_type_check";--> statement-breakpoint
ALTER TABLE "sections" DROP CONSTRAINT "sections_type_check";--> statement-breakpoint
ALTER TABLE "content_placements" ADD CONSTRAINT "content_placements_type_check" CHECK ("content_placements"."content_type" IN ('promotion', 'article'));--> statement-breakpoint
ALTER TABLE "sections" ADD CONSTRAINT "sections_type_check" CHECK ("sections"."type" IN ('promotions', 'articles', 'link'));
