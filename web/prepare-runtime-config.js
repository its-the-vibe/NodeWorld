import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const examplePath = fileURLToPath(new URL('./public/config.example.json', import.meta.url));
const runtimePath = fileURLToPath(new URL('./public/config.json', import.meta.url));

if (!existsSync(runtimePath)) {
  copyFileSync(examplePath, runtimePath);
}
