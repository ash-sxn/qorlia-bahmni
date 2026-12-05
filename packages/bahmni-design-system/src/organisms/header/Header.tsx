import { BAHMNI_HOME_PATH, useTranslation } from '@bahmni/services';
import {
  HeaderContainer,
  HeaderMenuButton,
  Header as CarbonHeader,
  HeaderName,
  HeaderGlobalBar,
  HeaderGlobalAction,
  SideNav,
  SideNavItems,
  SideNavLink,
  Breadcrumb,
  BreadcrumbItem,
} from '@carbon/react';
import React, { useContext, useEffect, useId, useState } from 'react';
import { Icon, ICON_SIZE } from '../../molecules/icon';
import { getHospitalBranding } from '../../utils/branding';
import { HeaderProps } from './models';
import { QorliaShellContext, ShellNav } from './shellNav';
import styles from './styles/Header.module.scss';
import { useHeaderSideNav } from './useHeaderSideNav';
import { isMobile } from './utils';

/**
 * Header component combines a header with side navigation, breadcrumbs, and global actions.
 * It provides a consistent navigation experience for the application.
 *
 * @component
 * @param {HeaderProps} props - The component props
 * @returns {React.ReactElement} The rendered component
 */
export const Header: React.FC<HeaderProps> = React.memo(
  ({
    brandName: suppliedBrandName,
    brandPrefix,
    brandHref = BAHMNI_HOME_PATH,
    breadcrumbItems = [],
    globalActions = [],
    globalFeatures = [],
    sideNavItems = [],
    activeSideNavItemId = null,
    onSideNavItemClick = () => {},
    isRail = false,
    ariaLabel = 'Header',
    extraContent,
    userMenu,
    menuToggle,
  }) => {
    const { t } = useTranslation();
    const hospitalBranding = getHospitalBranding();
    // Inside a Qorlia app the header also draws the shared side menu and top-bar
    // controls, unless the page brings its own section navigation.
    const shell = useContext(QorliaShellContext);
    const shellNavShown = shell !== null && sideNavItems.length === 0;
    const shellNavId = `qorlia-menu-${useId().replace(/:/g, '')}`;
    const [shellMenuOpen, setShellMenuOpen] = useState(false);
    useEffect(() => {
      if (!shellNavShown) return undefined;
      document.body.classList.add('qorlia-shell-nav');
      return () => document.body.classList.remove('qorlia-shell-nav');
    }, [shellNavShown]);
    const effectiveMenuToggle =
      menuToggle ??
      (shellNavShown && shell
        ? {
            expanded: shellMenuOpen,
            onToggle: () => setShellMenuOpen(!shellMenuOpen),
            controls: shellNavId,
            openLabel: shell.labels.open,
            closeLabel: shell.labels.close,
          }
        : undefined);
    const features = shell
      ? [...shell.globalFeatures, ...globalFeatures]
      : globalFeatures;
    const effectiveUserMenu = userMenu ?? shell?.userMenu;
    const brandName = suppliedBrandName ?? hospitalBranding.name;
    const { isSideNavExpanded, handleSideNavItemClick } =
      useHeaderSideNav(onSideNavItemClick);

    const renderBrand = () => {
      if (!brandName && !brandPrefix) return null;

      return (
        <HeaderName
          href={brandHref}
          prefix={brandPrefix ?? ''}
          className={
            brandName === hospitalBranding.name ? styles.qorliaBrand : undefined
          }
          data-testid="header-name"
        >
          {brandName === hospitalBranding.name &&
            (hospitalBranding.logoPath ? (
              <img
                className={styles.brandLogo}
                src={hospitalBranding.logoPath}
                alt=""
              />
            ) : (
              <span className={styles.qorliaMark} aria-hidden="true" />
            ))}
          <span>{brandName}</span>
          {brandName === hospitalBranding.name && (
            <span className={styles.brandCredit}>Built on Bahmni</span>
          )}
        </HeaderName>
      );
    };

    const renderBreadcrumbs = () => {
      if (breadcrumbItems.length === 0) return null;

      return (
        <Breadcrumb
          noTrailingSlash
          data-testid="breadcrumb"
          className={styles.breadcrumb}
        >
          {breadcrumbItems.map((item) => (
            <BreadcrumbItem
              key={item.id}
              href={item.href}
              isCurrentPage={item.isCurrentPage}
            >
              {item.label}
            </BreadcrumbItem>
          ))}
        </Breadcrumb>
      );
    };

    const renderGlobalBar = () => {
      if (
        globalActions.length === 0 &&
        !effectiveUserMenu &&
        features.length === 0
      )
        return null;

      return (
        <HeaderGlobalBar data-testid="header-global-bar">
          {features}
          {globalActions.map((action) => (
            <HeaderGlobalAction
              key={action.id}
              aria-label={action.label}
              onClick={action.onClick}
              tooltipAlignment="end"
              data-testid={`global-action-${action.id}`}
            >
              {action.renderIcon}
            </HeaderGlobalAction>
          ))}
          {effectiveUserMenu}
        </HeaderGlobalBar>
      );
    };

    const renderSideNav = (
      isMenuExpanded: boolean,
      onClickSideNavExpand: () => void,
    ) => {
      if (sideNavItems.length === 0) return null;
      const mobile = isMobile();
      const closeMobileMenu = () => {
        if (mobile && isMenuExpanded) onClickSideNavExpand();
      };

      return (
        <SideNav
          id="qorlia-side-navigation"
          aria-label={t('SIDE_NAVIGATION', { defaultValue: 'Main menu' })}
          expanded={mobile ? isMenuExpanded : isSideNavExpanded && !isRail}
          isPersistent
          isRail={isRail && !mobile}
          onOverlayClick={closeMobileMenu}
          onSideNavBlur={closeMobileMenu}
          data-testid="side-nav"
          className={styles.sideNavItems}
        >
          <SideNavItems>
            {sideNavItems.map((item) => (
              <SideNavLink
                key={item.id}
                renderIcon={() => (
                  <Icon
                    name={item.icon}
                    id={`sidebar-icon-${item.id}`}
                    size={ICON_SIZE.LG}
                    fixedWidth
                  />
                )}
                href={item.href ?? '#'}
                onClick={(e) => {
                  handleSideNavItemClick(e, item.id);
                  closeMobileMenu();
                }}
                isActive={item.id === activeSideNavItemId}
                data-testid={`sidenav-item-${item.id}`}
                large
              >
                {item.label}
              </SideNavLink>
            ))}
          </SideNavItems>
        </SideNav>
      );
    };

    return (
      <>
        <HeaderContainer
          render={({
            isSideNavExpanded: isMenuExpanded,
            onClickSideNavExpand,
          }) => (
            <CarbonHeader aria-label={ariaLabel} data-testid="header">
              {effectiveMenuToggle && sideNavItems.length === 0 && (
                <HeaderMenuButton
                  aria-label={
                    effectiveMenuToggle.expanded
                      ? effectiveMenuToggle.closeLabel
                      : effectiveMenuToggle.openLabel
                  }
                  aria-expanded={effectiveMenuToggle.expanded}
                  aria-controls={effectiveMenuToggle.controls}
                  isActive={effectiveMenuToggle.expanded}
                  onClick={effectiveMenuToggle.onToggle}
                />
              )}
              {sideNavItems.length > 0 && (
                <HeaderMenuButton
                  aria-label={
                    isMenuExpanded ? 'Close navigation' : 'Open navigation'
                  }
                  aria-expanded={isMenuExpanded}
                  aria-controls="qorlia-side-navigation"
                  isActive={isMenuExpanded}
                  onClick={onClickSideNavExpand}
                />
              )}
              {renderBrand()}
              {renderBreadcrumbs()}
              {renderGlobalBar()}
              {renderSideNav(isMenuExpanded, onClickSideNavExpand)}
              {extraContent}
            </CarbonHeader>
          )}
        />
        {shellNavShown && shell && (
          <ShellNav
            chrome={shell}
            id={shellNavId}
            open={shellMenuOpen}
            onClose={() => setShellMenuOpen(false)}
          />
        )}
      </>
    );
  },
);

Header.displayName = 'Header';
export default Header;
