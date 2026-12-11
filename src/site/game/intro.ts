/** Правила показываются один раз; «увидел» хранится в этом браузере (с try/catch: хранилища может не быть). */
const KEY = 'frnk-game-intro'

export function introSeen(storage: Pick<Storage, 'getItem'> | null = safe()): boolean {
    try {
        return storage?.getItem(KEY) === '1'
    } catch {
        return false
    }
}

export function markIntroSeen(storage: Pick<Storage, 'setItem'> | null = safe()): void {
    try {
        storage?.setItem(KEY, '1')
    } catch {
        /* без сохранения правила покажутся снова — не страшно */
    }
}

function safe(): Storage | null {
    try {
        return window.localStorage
    } catch {
        return null
    }
}
