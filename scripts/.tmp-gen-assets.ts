import { writeFileSync } from 'node:fs';
import { storyTemplateAssets } from '../src/main/storyTemplateAssets.js';
for (const asset of storyTemplateAssets()) {
  console.log(asset.path, asset.data.length);
  writeFileSync(`/tmp/asset-${asset.subjectId}.bin`, asset.data);
}
