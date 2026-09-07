/**
 * 把一份明文密钥交进来的那个口子。**交出去就不再属于调用方。**
 *
 * SDK 收下之后会 `takeSecretBytes` 把这块内存取走、并把这里置成空数组
 * ——所以 App 传进来以后不要再读自己那个 `Uint8Array`，也不要留第二份
 * 引用。这条是**硬边界的一部分**：明文在 JavaScript 里活得越短越好，
 * 真正的保管在 Host。
 *
 * 这是唯一一处明文允许出现在 JS 侧的形状，因为「把密钥写进去」这件事
 * 总得有个入口；此后一切读取都只经引用（`ExactRef<"credential">`）。
 */
export interface SecretIngress {
  plaintext: Uint8Array;
}

/**
 * 取走明文并**就地置空**。所有权转移，不是拷贝。
 *
 * 不导出给 App：它的用处是「SDK 收下这份密钥」，App 调它只会把自己
 * 刚填好的东西清掉。
 */
export function takeSecretBytes(secret: SecretIngress): Uint8Array {
  const bytes = secret.plaintext;
  secret.plaintext = new Uint8Array(0);
  return bytes;
}

export function zeroize(bytes: Uint8Array): void {
  bytes.fill(0);
}
