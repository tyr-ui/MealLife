import { useEffect, useRef, useState, type FormEvent } from 'react'
import { recipeLinkSchema, readRecipeImage } from '../domain/recipeLinks'
import type { ScreenProps } from './context'

export function RecipeLibrary({ state, commit, onDraftChange }: Pick<ScreenProps, 'state' | 'commit'> & { onDraftChange: (dirty: boolean) => void }) {
  const [issue, setIssue] = useState('')
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeIssue, setRemoveIssue] = useState<{id:string;message:string}>()
  const writing = useRef(false)
  const generation = useRef(0)
  const references = state.recipeLinks ?? []

  useEffect(() => () => onDraftChange(false), [onDraftChange])
  useEffect(() => () => { generation.current++ }, [])

  function checkDraft(form: HTMLFormElement) {
    const fields = new FormData(form)
    const image = fields.get('image')
    onDraftChange(Boolean(fields.get('title') || fields.get('url') || (image instanceof File && image.name)))
  }

  async function addReference(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (writing.current) return
    setIssue('')
    const form = event.currentTarget
    const fields = new FormData(form)
    const file = fields.get('image')
    const attempt = ++generation.current
    writing.current = true
    setSaving(true)
    try {
      const image = file instanceof File && file.size ? await readRecipeImage(file) : undefined
      if (generation.current !== attempt) return
      const result = recipeLinkSchema.safeParse({
        id: crypto.randomUUID(), title: fields.get('title'), url: fields.get('url'), image,
      })
      if (!result.success) throw new Error('料理名と、ユーザー名やパスワードを含まないURLを入力してください。')
      const link = { ...result.data, url: new URL(result.data.url).href }
      const saved = await commit((latest) => {
        const links = latest.recipeLinks ?? []
        if (links.some(({ url }) => new URL(url).href === link.url)) throw new Error('このURLは登録済みです。')
        if (links.length >= 30) throw new Error('参照レシピは30件まで登録できます。')
        return { state: { ...latest, recipeLinks: [...links, link] }, message: 'レシピの参照先を保存しました。' }
      })
      if (saved && generation.current === attempt) {
        form.reset()
        onDraftChange(false)
      }
    } catch (error) {
      if (generation.current === attempt) setIssue(error instanceof Error ? error.message : '参照先を保存できませんでした。')
    } finally {
      if (generation.current === attempt) {
        writing.current = false
        setSaving(false)
      }
    }
  }

  async function removeReference(link: (typeof references)[number]) {
    if (writing.current || !window.confirm('「' + link.title + '」の参照先を削除しますか？')) return
    writing.current = true
    setRemoving(true)
    setRemoveIssue(undefined)
    try {
      let failure = ''
      const saved = await commit(latest => {
        const current = latest.recipeLinks?.find(item => item.id === link.id)
        if (!current) return { state: latest, message: 'この参照先はすでに削除されています。' }
        if (JSON.stringify(current) !== JSON.stringify(link)) throw Error('別の操作で参照先が更新されました。最新の内容を確認してください。')
        return {
          state: { ...latest, recipeLinks: latest.recipeLinks!.filter(item => item.id !== link.id) },
          message: '「' + link.title + '」の参照先を削除しました。',
        }
      }, undefined, message => { failure = message })
      if (!saved) setRemoveIssue({id:link.id,message:failure || '少し待ってから、もう一度お試しください。'})
    } finally {
      writing.current = false
      setRemoving(false)
    }
  }

  return <section className="panel">
    <h2>レシピの参照先</h2>
    <p>登録先のURLを開いてレシピを確認できます。参照先は端末に保存されます。</p>
    {references.length > 0 && <ul className="clean-list">{references.map((link) => <li key={link.id} className="summary-row">
      <div>
        {link.image && <img className="recipe-image" src={link.image} alt={link.title + 'の完成イメージ'} loading="lazy" />}
        <a href={link.url} rel="noreferrer noopener" target="_blank">{link.title}</a>
        <p>{new URL(link.url).hostname}</p>
        {removeIssue?.id===link.id&&<p className="notice error" role="alert">参照先を削除できませんでした。{removeIssue.message}</p>}
      </div>
      <button type="button" aria-label={link.title + 'の参照先を削除'} disabled={saving||removing} onClick={() => void removeReference(link)}>削除</button>
    </li>)}</ul>}
    <details>
      <summary>新しい参照先を登録</summary>
      <form className="stacked-form" onChange={(event) => checkDraft(event.currentTarget)} onSubmit={(event) => void addReference(event)} aria-busy={saving}>
        <fieldset className="stacked-form" disabled={saving||removing}>
        <legend>参照先の入力</legend>
        <label>料理名<input name="title" required maxLength={80} /></label>
        <label>参照URL<input name="url" type="url" required maxLength={2048} /></label>
        <label>完成イメージ（任意）<input name="image" type="file" accept="image/png,image/jpeg,image/webp" /></label>
        <p className="muted">自分で撮影した画像か、利用許諾のある画像を選んでください。128 KBまで保存できます。</p>
        <button type="submit">参照先を保存</button>
        </fieldset>
        {saving && <p role="status">参照先を保存中…</p>}
        {issue && <p role="alert">{issue}</p>}
      </form>
    </details>
  </section>
}
