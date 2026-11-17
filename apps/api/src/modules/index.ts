/** The module registry. Adding a module = add its folder and list its manifest here. */
import { articlesModule } from './articles/manifest.ts';
import { promotionsModule } from './promotions/manifest.ts';
import { tenderResponsesModule } from './tender-responses/manifest.ts';
import { tendersModule } from './tenders/manifest.ts';
import type { ModuleManifest } from './types.ts';

export const MODULES: readonly ModuleManifest[] = [
  promotionsModule,
  articlesModule,
  tendersModule,
  tenderResponsesModule,
] as unknown as readonly ModuleManifest[];
