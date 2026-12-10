import Mock from 'mockjs';
import { isSSR } from '@/utils/is';
import setupMock from '@/utils/setupMock';
import { generatePermission } from '@/routes';

if (!isSSR) {
  Mock.XHR.prototype.withCredentials = true;

  setupMock({
    setup: () => {
      // 当前登录用户信息（单机版本地登录，无后端账号体系）
      const userRole = window.localStorage.getItem('userRole') || 'admin';
      Mock.mock(new RegExp('/api/user/userInfo'), () => ({
        name: '会计',
        avatar: '',
        email: '',
        job: 'accountant',
        jobName: '代账会计',
        organization: '会计部',
        organizationName: '会计部',
        location: '',
        locationName: '',
        introduction: '',
        personalWebsite: '',
        verified: true,
        phoneNumber: '',
        accountId: 'local',
        registrationTime: '',
        permissions: generatePermission(userRole),
      }));

      // 登录
      Mock.mock(new RegExp('/api/user/login'), (params) => {
        const { userName, password } = JSON.parse(params.body);
        if (!userName) {
          return {
            status: 'error',
            msg: '用户名不能为空',
          };
        }
        if (!password) {
          return {
            status: 'error',
            msg: '密码不能为空',
          };
        }
        if (userName === 'admin' && password === 'admin') {
          return {
            status: 'ok',
          };
        }
        return {
          status: 'error',
          msg: '账号或者密码错误',
        };
      });
    },
  });
}
