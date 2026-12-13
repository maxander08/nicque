process.env.AWS_EXECUTION_ENV ??= 'AWS_Lambda_nodejs20.x';
// Launch helper: uses the self-contained Chromium of @sparticuz/chromium when the system lacks browser libraries.
import { chromium } from 'playwright-core';
import sparticuz from '@sparticuz/chromium';
export async function launch() {
  const executablePath = await sparticuz.executablePath();
  process.env.LD_LIBRARY_PATH = ['/tmp/al2023/lib', '/tmp/al2023/lib64', process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  return chromium.launch({ executablePath, headless: true, args: [...sparticuz.args, '--no-sandbox', '--hide-scrollbars'] });
}
