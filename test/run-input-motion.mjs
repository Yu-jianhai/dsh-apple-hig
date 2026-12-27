#!/usr/bin/env node
/**
 * run-input-motion.mjs —— 输入框收展动画的真时间夹具（需要 rAF 与 ResizeObserver 真跑）。
 *
 * `run-fixture.mjs` 的 --dump-dom + --virtual-time-budget 不按真实帧推进 rAF，量不到
 * 200ms 动画的中间帧；这里用本机桌面端自带的 puppeteer-core 启一个真实无头 Edge，
 * 按真实墙钟跑 test/input-motion-fixture.html，再把夹具里的 PASS/FAIL 原样打印。
 *
 * 用法：node test/run-input-motion.mjs
 */
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire('C:/Users/yujia/.dsh/profiles/desktop/node_modules/')
let puppeteer
try {
  puppeteer = require('puppeteer-core')
} catch {
  console.log('没找到 puppeteer-core（本机桌面端依赖），跳过真时间夹具')
  process.exit(2)
}
const browserPath = process.env.AHIG_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const fixture = path.join(here, 'input-motion-fixture.html')

const browser = await puppeteer.launch({
  executablePath: browserPath,
  headless: true,
  args: ['--no-first-run', '--no-default-browser-check', '--disable-gpu'],
  defaultViewport: { width: 1280, height: 900 },
})
try {
  const page = await browser.newPage()
  await page.goto(pathToFileURL(fixture).href, { waitUntil: 'load', timeout: 30000 })
  await page.waitForFunction(() => document.title === 'ALL PASS' || document.title === 'FAIL', { timeout: 30000 })
  const text = await page.$eval('#out', (el) => el.textContent)
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => /^(PASS|FAIL)/.test(l))
  for (const line of lines) console.log('  ' + line)
  const failed = lines.filter((l) => l.startsWith('FAIL'))
  console.log(failed.length ? `\n${failed.length} 项失败` : `\n全部通过（${lines.length} 项）`)
  process.exitCode = failed.length ? 1 : 0
} finally {
  await browser.close()
}
