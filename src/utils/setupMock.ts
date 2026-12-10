/**
 * 本地单机版：登录与用户信息接口始终由 mock 提供，
 * 生产构建同样启用，否则登录请求会打到本地服务返回 501。
 */
export default (config: { mock?: boolean; setup: () => void }) => {
  const { mock = true, setup } = config;
  if (mock === false) return;
  setup();
};
