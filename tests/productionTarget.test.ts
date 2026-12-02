import { spawnSync } from 'node:child_process'
import { expect,it } from 'vitest'
it('本番公開スクリプトは他の実プロジェクトへの操作を認証前に拒否する',()=>{
 for(const project of ['shinseikatsu-a8922','futarikakeibo-f281b','demo-meallife','other-project']){
  for(const mode of ['--check','--deploy']){
   const result=spawnSync(process.execPath,['scripts/deploy-beta.mjs',mode,'--project',project],{encoding:'utf8',timeout:5000})
   expect(result.status).toBe(1)
   expect(result.stderr).toContain('meallife のみ確認・公開できます')
  }
 }
})
