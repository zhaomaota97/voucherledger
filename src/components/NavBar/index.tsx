import React, { useContext, useEffect } from 'react';
import {
  Tooltip,
  Input,
  Avatar,
  Select,
  Dropdown,
  Menu,
  Divider,
  Message,
  Button,
  Tag,
} from '@arco-design/web-react';
import {
  IconNotification,
  IconSunFill,
  IconMoonFill,
  IconUser,
  IconSettings,
  IconPoweroff,
  IconExperiment,
  IconDashboard,
  IconInteraction,
  IconTag,
  IconLoading,
} from '@arco-design/web-react/icon';
import { useSelector, useDispatch } from 'react-redux';
import { useLocation, useHistory } from 'react-router-dom';
import { GlobalState } from '@/store';
import { GlobalContext } from '@/context';
import useLocale from '@/utils/useLocale';
import Logo from '@/assets/logo.svg';
import IconButton from './IconButton';
import MessageBox from '@/components/MessageBox';
import Settings from '../Settings';
import styles from './style/index.module.less';
import BRAND from '@/branding';
import useStorage from '@/utils/useStorage';
import { getUser, clearAuth } from '@/utils/auth';
import { generatePermission } from '@/routes';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { parsePeriod } from '@/bookkeeping/period';

function Navbar({ show }: { show: boolean }) {
  const t = useLocale();
  const location = useLocation();
  const { enterprises, enterprise, setEnterpriseId, scope, setScope, period, availablePeriods, setPeriodLabel } = useEnterprise();
  const history = useHistory();
  const GLOBAL_KEY = '__global__';
  const { userInfo, userLoading } = useSelector((state: GlobalState) => state);
  const dispatch = useDispatch();

  const [_, setUserStatus] = useStorage('userStatus');
  const authUser = getUser();
  const role = authUser?.role === 'admin' ? 'admin' : 'user';

  const { theme, setTheme } = useContext(GlobalContext);

  function logout() {
    clearAuth();
    setUserStatus('logout');
    window.location.href = '/login';
  }

  function onMenuItemClick(key) {
    if (key === 'logout') {
      logout();
    } else if (key === 'admin-space') {
      history.push('/admin/overview');
    } else if (key === 'setting') {
      history.push('/bookkeeping/enterprise');
    } else {
      Message.info(`You clicked ${key}`);
    }
  }

  useEffect(() => {
    dispatch({
      type: 'update-userInfo',
      payload: {
        userInfo: {
          ...userInfo,
          permissions: generatePermission(role),
        },
      },
    });
  }, [role]);

  if (!show) {
    return (
      <div className={styles['fixed-settings']}>
        <Settings
          trigger={
            <Button icon={<IconSettings />} type="primary" size="large" />
          }
        />
      </div>
    );
  }

  const droplist = (
    <Menu onClickMenuItem={onMenuItemClick}>
      <Menu.Item key="role" disabled>
        <IconUser className={styles['dropdown-icon']} />
        <span className={styles['user-role']}>
          {authUser?.display_name || authUser?.account || '未登录'}
          {role === 'admin' ? '（管理员）' : ''}
        </span>
      </Menu.Item>
      {role === 'admin' && (
        <Menu.Item key="admin-space">
          <IconSettings className={styles['dropdown-icon']} />
          管理空间
        </Menu.Item>
      )}
      <Menu.Item key="setting">
        <IconSettings className={styles['dropdown-icon']} />
        {t['menu.user.setting']}
      </Menu.Item>
      <Menu.SubMenu
        key="more"
        title={
          <div style={{ width: 80 }}>
            <IconExperiment className={styles['dropdown-icon']} />
            {t['message.seeMore']}
          </div>
        }
      >
        <Menu.Item key="workplace">
          <IconDashboard className={styles['dropdown-icon']} />
          {t['menu.dashboard.workplace']}
        </Menu.Item>
        <Menu.Item key="card list">
          <IconInteraction className={styles['dropdown-icon']} />
          {t['menu.list.cardList']}
        </Menu.Item>
      </Menu.SubMenu>

      <Divider style={{ margin: '4px 0' }} />
      <Menu.Item key="logout">
        <IconPoweroff className={styles['dropdown-icon']} />
        {t['navbar.logout']}
      </Menu.Item>
    </Menu>
  );

  return (
    <div className={styles.navbar}>
      <div className={styles.left}>
        <div className={styles.logo}>
          <Logo />
          <div className={styles['logo-name']}>{BRAND.name}</div>
        </div>
        <Select
          className={styles['enterprise-select']}
          value={scope === 'global' ? GLOBAL_KEY : enterprise.id}
          options={[
            {
              label: '工作台（全部客户）',
              value: GLOBAL_KEY,
            },
            ...enterprises.map((item) => ({
              label: item.name,
              value: item.id,
            })),
          ]}
          onChange={(value) => {
            if (value === GLOBAL_KEY) {
              setScope('global');
              history.push('/bookkeeping/enterprise');
            } else {
              setEnterpriseId(value as string);
              history.push('/bookkeeping/ledger');
            }
          }}
          triggerProps={{ autoAlignPopupMinWidth: true }}
        />
        <Select
          className={styles['enterprise-select']}
          style={{ width: 160 }}
          value={period.key}
          options={availablePeriods.map((key) => ({
            label: parsePeriod(key).label,
            value: key,
          }))}
          onChange={(value) => setPeriodLabel(parsePeriod(value as string).label)}
          triggerProps={{ autoAlignPopupMinWidth: true }}
        />
      </div>
      <ul className={styles.right}>
        <li>
          <Input.Search
            className={styles.round}
            placeholder={t['navbar.search.placeholder']}
          />
        </li>
        <li>
          <Tooltip
            content={
              theme === 'light'
                ? t['settings.navbar.theme.toDark']
                : t['settings.navbar.theme.toLight']
            }
          >
            <IconButton
              icon={theme !== 'dark' ? <IconMoonFill /> : <IconSunFill />}
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            />
          </Tooltip>
        </li>
        <Settings />
        {userInfo && (
          <li>
            <Dropdown droplist={droplist} position="br" disabled={userLoading}>
              <Avatar size={32} style={{ cursor: 'pointer' }}>
                {userLoading ? (
                  <IconLoading />
                ) : (
                  <img alt="avatar" src={userInfo.avatar} />
                )}
              </Avatar>
            </Dropdown>
          </li>
        )}
      </ul>
    </div>
  );
}

export default Navbar;


