import { chromium } from 'playwright'

const URL = 'http://localhost:5173/'

function computedVar(page, name) {
  return page.evaluate((n) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue(n)
    return v.trim()
  }, name)
}

const run = async () => {
  // 自带超时，避免卡死
  const guard = setTimeout(() => {
    console.error('TIMEOUT: 浏览器未能在 60s 内就绪')
    process.exit(2)
  }, 60000)

  const browser = await chromium.launch()
  const page = await browser.newPage()
  const logs = []
  page.on('console', (m) => logs.push(`[console] ${m.text()}`))
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))

  await page.goto(URL, { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  clearTimeout(guard)

  const beforeTheme = await page.evaluate(() => document.documentElement.dataset.theme)
  const beforePrimary = await computedVar(page, '--el-color-primary')

  // 打开“皮肤”下拉
  await page.getByRole('button', { name: /皮肤|暗色/ }).click()
  await page.waitForTimeout(400)
  // 点击“翠绿”
  await page.getByText('翠绿', { exact: true }).click()
  await page.waitForTimeout(500)

  const afterTheme = await page.evaluate(() => document.documentElement.dataset.theme)
  const afterPrimary = await computedVar(page, '--el-color-primary')
  const afterHasDarkClass = await page.evaluate(() =>
    document.documentElement.classList.contains('dark')
  )

  console.log('=== 实测结果 ===')
  console.log('切换前 data-theme =', JSON.stringify(beforeTheme), '| --el-color-primary =', beforePrimary)
  console.log('切换后 data-theme =', JSON.stringify(afterTheme), '| --el-color-primary =', afterPrimary, '| 有 .dark 类 =', afterHasDarkClass)
  if (logs.length) console.log('页面日志:\n' + logs.join('\n'))

  await browser.close()
}

run().catch((e) => {
  console.error('TEST ERROR', e)
  process.exit(1)
})
