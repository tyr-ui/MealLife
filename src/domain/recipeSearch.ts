export const recipeSearchSources=[
 {id:'cookpad',name:'クックパッド',domain:'cookpad.com'},
 {id:'kurashiru',name:'クラシル',domain:'kurashiru.com'},
 {id:'delish',name:'デリッシュキッチン',domain:'delishkitchen.tv'},
 {id:'rakuten',name:'楽天レシピ',domain:'recipe.rakuten.co.jp'},
 {id:'kikkoman',name:'キッコーマン ホームクッキング',domain:'kikkoman.co.jp'},
 {id:'all',name:'Web全体',domain:''},
] as const
export type RecipeSearchSource=typeof recipeSearchSources[number]['id']
export function recipeSearchLinks(raw:string){
 const query=raw.normalize('NFKC').split('').map(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127?' ':c).join('').trim().replace(/\s+/g,' ')
 if(!query||query.length>120)return []
 return recipeSearchSources.map(source=>{
  const url=new URL('https://www.google.com/search')
  url.searchParams.set('q',[query,'レシピ',source.domain?'site:'+source.domain:''].filter(Boolean).join(' '))
  return {...source,url:url.href}
 })
}
