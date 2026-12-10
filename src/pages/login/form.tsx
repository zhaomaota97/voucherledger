import {
  Form,
  Input,
  Checkbox,
  Link,
  Button,
  Space,
  Message,
} from '@arco-design/web-react';
import { FormInstance } from '@arco-design/web-react/es/Form';
import { IconLock, IconUser } from '@arco-design/web-react/icon';
import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import useStorage from '@/utils/useStorage';
import useLocale from '@/utils/useLocale';
import { setToken, setUser } from '@/utils/auth';
import locale from './locale';
import styles from './style/index.module.less';

export default function LoginForm() {
  const formRef = useRef<FormInstance>();
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loginParams, setLoginParams, removeLoginParams] =
    useStorage('loginParams');

  const t = useLocale(locale);

  const [rememberPassword, setRememberPassword] = useState(!!loginParams);

  function afterLoginSuccess(params) {
    if (rememberPassword) {
      setLoginParams(JSON.stringify(params));
    } else {
      removeLoginParams();
    }
    localStorage.setItem('userStatus', 'login');
    window.location.href = '/';
  }

  function handleAuthResponse(res, params) {
    const { token, user } = res.data || {};
    if (!token || !user) {
      setErrorMessage(res.data?.detail || '登录失败');
      return;
    }
    setToken(token);
    setUser(user);
    afterLoginSuccess(params);
  }

  function submit(params) {
    setErrorMessage('');
    setLoading(true);
    const url = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
    axios
      .post(url, {
        account: params.userName,
        password: params.password,
      })
      .then((res) => handleAuthResponse(res, params))
      .catch((err) => {
        const detail =
          err?.response?.data?.detail ||
          err?.response?.data?.msg ||
          t['login.form.login.errMsg'];
        setErrorMessage(
          Array.isArray(detail) ? '参数不合法' : String(detail || '')
        );
      })
      .finally(() => setLoading(false));
  }

  function onSubmitClick() {
    formRef.current.validate().then((values) => {
      submit(values);
    });
  }

  useEffect(() => {
    const rememberPassword = !!loginParams;
    setRememberPassword(rememberPassword);
    if (formRef.current && rememberPassword) {
      const parseParams = JSON.parse(loginParams);
      formRef.current.setFieldsValue(parseParams);
    }
  }, [loginParams]);

  const toggleMode = () => {
    setMode(mode === 'login' ? 'register' : 'login');
    setErrorMessage('');
  };

  return (
    <div className={styles['login-form-wrapper']}>
      <div className={styles['login-form-title']}>
        {mode === 'login' ? t['login.form.title'] : '注册新账号'}
      </div>
      <div className={styles['login-form-sub-title']}>
        {mode === 'login'
          ? t['login.form.subTitle']
          : '注册后是一个空账套，不会看到任何既有数据'}
      </div>
      <div className={styles['login-form-error-msg']}>{errorMessage}</div>
      <Form
        className={styles['login-form']}
        layout="vertical"
        ref={formRef}
        initialValues={{ userName: '', password: '' }}
      >
        <Form.Item
          field="userName"
          rules={[{ required: true, message: t['login.form.userName.errMsg'] }]}
        >
          <Input
            prefix={<IconUser />}
            placeholder={t['login.form.userName.placeholder']}
            onPressEnter={onSubmitClick}
          />
        </Form.Item>
        <Form.Item
          field="password"
          rules={[
            { required: true, message: t['login.form.password.errMsg'] },
            ...(mode === 'register'
              ? [{ minLength: 6, message: '密码至少 6 位' }]
              : []),
          ]}
        >
          <Input.Password
            prefix={<IconLock />}
            placeholder={t['login.form.password.placeholder']}
            onPressEnter={onSubmitClick}
          />
        </Form.Item>
        <Space size={16} direction="vertical">
          {mode === 'login' && (
            <div className={styles['login-form-password-actions']}>
              <Checkbox
                checked={rememberPassword}
                onChange={setRememberPassword}
              >
                {t['login.form.rememberPassword']}
              </Checkbox>
              <Link>{t['login.form.forgetPassword']}</Link>
            </div>
          )}
          <Button
            type="primary"
            long
            onClick={onSubmitClick}
            loading={loading}
          >
            {mode === 'login' ? t['login.form.login'] : '注册并登录'}
          </Button>
          <Button
            type="text"
            long
            className={styles['login-form-register-btn']}
            onClick={toggleMode}
          >
            {mode === 'login' ? t['login.form.register'] : '返回登录'}
          </Button>
        </Space>
      </Form>
    </div>
  );
}
