ALTER TABLE "sites" ADD COLUMN "brand_color" text;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "brand_accent" text;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "logo_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_logo_asset_id_assets_id_fk" FOREIGN KEY ("logo_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_brand_color_check" CHECK ("sites"."brand_color" IS NULL OR "sites"."brand_color" ~ '^#[0-9a-f]{6}$');--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_brand_accent_check" CHECK ("sites"."brand_accent" IS NULL OR "sites"."brand_accent" ~ '^#[0-9a-f]{6}$');