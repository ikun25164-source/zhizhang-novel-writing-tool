import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
// JDK 只从环境变量取：ZHIZHANG_JAVA_HOME 优先，其次 JAVA_HOME；
// 都没有时交给 gradlew 自己找系统 JDK。
const javaHome = process.env.ZHIZHANG_JAVA_HOME || process.env.JAVA_HOME || ''
if (!javaHome) console.log('未设置 ZHIZHANG_JAVA_HOME / JAVA_HOME，使用 gradlew 默认的 JDK')
const gradle = path.resolve('android/gradlew.bat')
const result = spawnSync(gradle, ['assembleRelease'], {
  cwd: path.resolve('android'),
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    ...(javaHome ? { JAVA_HOME: javaHome, PATH: `${javaHome}/bin;${process.env.PATH}` } : {}),
  },
})
if (result.status !== 0) process.exit(result.status || 1)

const src = path.resolve('android/app/build/outputs/apk/release/app-release.apk')
// 默认输出到仓库内 release/android（已被 .gitignore 忽略），可用 ZHIZHANG_APK_OUT 覆盖
const outDir = process.env.ZHIZHANG_APK_OUT
  ? path.resolve(process.env.ZHIZHANG_APK_OUT)
  : path.resolve('release/android')
fs.mkdirSync(outDir, { recursive: true })
const dest = path.join(outDir, `码字机-${pkg.version}.apk`)
if (fs.existsSync(dest)) {
  const mtime = new Date(fs.statSync(dest).mtimeMs)
  const pad = (n) => String(n).padStart(2, '0')
  const stamp = `${mtime.getFullYear()}${pad(mtime.getMonth() + 1)}${pad(mtime.getDate())}${pad(mtime.getHours())}${pad(mtime.getMinutes())}`
  const archive = path.join(outDir, `码字机-${pkg.version}-${stamp}.apk`)
  if (!fs.existsSync(archive)) fs.copyFileSync(dest, archive)
  console.log(`上一版已留档: ${archive}`)
}
fs.copyFileSync(src, dest)
console.log(`APK 已输出: ${dest} (${(fs.statSync(dest).size / 1024 / 1024).toFixed(1)} MB)`)
