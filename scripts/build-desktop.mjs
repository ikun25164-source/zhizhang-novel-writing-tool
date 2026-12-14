import { spawnSync } from 'node:child_process'
import path from 'node:path'

// 默认输出到仓库内 release/electron（已被 .gitignore 忽略），可用 ZHIZHANG_BUILD_OUT 覆盖，
// 例如把安装包放到仓库外的发布目录：ZHIZHANG_BUILD_OUT=../zhizhang-release/electron
const outDir = process.env.ZHIZHANG_BUILD_OUT
  ? path.resolve(process.env.ZHIZHANG_BUILD_OUT)
  : path.resolve('release/electron')

console.log(`Windows 产物输出目录: ${outDir}`)
const cli = path.resolve('node_modules/electron-builder/cli.js')
const result = spawnSync(process.execPath, [cli, '--win', `--config.directories.output=${outDir}`], {
  stdio: 'inherit',
})
if (result.status !== 0) process.exit(result.status || 1)
