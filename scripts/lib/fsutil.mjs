// 原子写：先写临时文件再改名。
//
// 为什么要它：这台机器上 `writeFileSync(现有文件)` 会偶发 ERROR_UNKNOWN(-4094) ——
// Windows 下被别的进程/杀软短暂占用的典型表现（实测改名是通的，直接覆盖却失败）。
// 二进制产物（二维码、截图）生成失败会留下半张图，比报错更糟，所以统一走原子写。
import { writeFileSync, renameSync, unlinkSync, existsSync } from 'node:fs';

export function writeFileAtomic(path, data, encoding) {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, data, encoding);
  try {
    renameSync(tmp, path);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      /* 临时文件删不掉也不影响主流程 */
    }
    throw err;
  }
  return existsSync(path);
}
