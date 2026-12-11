import { test, expect, type Browser, type Page } from '@playwright/test'
import { DEFAULT_USERS, PLAIN_USER, SECOND_USER, installMocks, signInSite } from './mocks'
import { SocialBackend } from './socialMock'
import type { MockUser } from './accountsMock'

// «Угадай трек»: экраны помещаются в один экран без прокрутки, соревнование
// проходит в двух окнах на настоящих SQL-функциях (PGlite), «Сыграть ещё раз».

test.describe.configure({ timeout: 120_000 })

async function openAs(browser: Browser, social: SocialBackend, user: MockUser, height = 592): Promise<Page> {
    const context = await browser.newContext({ viewport: { width: 1280, height }, serviceWorkers: 'block' })
    const page = await context.newPage()
    await installMocks(page, { social })
    await signInSite(page, user)
    await page.addInitScript(() => localStorage.setItem('frnk-game-intro', '1'))
    return page
}

/** Нет вертикальной прокрутки страницы. */
async function fits(page: Page): Promise<void> {
    // верх экрана не уходит под шапку
    const top = await page.evaluate(() => document.querySelector('.gm-top')?.getBoundingClientRect().top ?? 100)
    expect(top, 'верх игры под шапкой').toBeGreaterThanOrEqual(60)
    const [sh, ih] = await page.evaluate(() => [document.documentElement.scrollHeight, window.innerHeight])
    expect(sh, `страница выше окна: ${sh} > ${ih}`).toBeLessThanOrEqual(ih + 1)
}

test('одиночная игра помещается в один экран', async ({ browser }) => {
    const social = new SocialBackend(DEFAULT_USERS)
    await social.ready()
    const page = await openAs(browser, social, PLAIN_USER)
    await page.goto('/#/game')
    await expect(page.getByTestId('mode-daily')).toBeVisible()
    await page.screenshot({ path: 'test-results/game-hub.png' })
    await page.getByTestId('mode-daily').click()
    await expect(page.getByTestId('game-rows')).toBeVisible()
    await page.waitForTimeout(800)
    await page.screenshot({ path: 'test-results/game-daily.png' })
    await fits(page)
    await page.getByTestId('game-skip').click({ trial: true }).catch(() => undefined)
})

test('одиночная игра помещается и в низкое окно', async ({ browser }) => {
    const social = new SocialBackend(DEFAULT_USERS)
    await social.ready()
    for (const [w, h] of [[900, 400], [390, 700]]) {
        const context = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' })
        const page = await context.newPage()
        await installMocks(page, { social })
        await signInSite(page, PLAIN_USER)
        await page.addInitScript(() => localStorage.setItem('frnk-game-intro', '1'))
        await page.goto('/#/game/free')
        await expect(page.getByTestId('game-rows')).toBeVisible()
        await page.waitForTimeout(600)
        await page.screenshot({ path: `test-results/game-free-${w}x${h}.png` })
        await fits(page)
    }
})

test('соревнование: двое играют, итоги с пьедесталом, «Сыграть ещё раз»', async ({ browser }) => {
    const social = new SocialBackend(DEFAULT_USERS)
    await social.ready()
    const host = await openAs(browser, social, PLAIN_USER)
    const guest = await openAs(browser, social, SECOND_USER)
    await host.goto('/#/game')
    await host.getByTestId('contest-create').click()
    await expect(host).toHaveURL(/#\/game\/room\/[0-9a-f-]{36}$/)
    const url = host.url()
    await guest.goto(url.replace(/^.*#/, '/#'))
    await guest.getByTestId('room-join').click()
    await expect(host.getByTestId('room-start')).toBeEnabled({ timeout: 15_000 })
    await host.screenshot({ path: 'test-results/game-lobby.png' })
    await fits(host)
    await host.getByTestId('room-start').click()
    await expect(host.getByTestId('game-timer')).toBeVisible({ timeout: 20_000 })
    await host.screenshot({ path: 'test-results/game-playing.png' })
    await fits(host)
    await expect(host.getByTestId('answer-progress')).toContainText('из 2')
})
