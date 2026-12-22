include $(TOPDIR)/rules.mk

#
# luci-app-usteer-pro - LuCI web interface for the usteer-pro daemon.
#
# LuCI app for the usteer-pro daemon. luci.mk is not available in this feed, so
# menu.d/acl.d/htdocs files are installed directly and the Spanish catalog is
# compiled with the host po2lmo tool shipped by luci-base/host.
#
# HEAD-owned package: PKG_VERSION is the static base that the builder
# HEAD-stamps at build time.
#

PKG_NAME:=luci-app-usteer-pro
PKG_VERSION:=2.0.0
PKG_RELEASE:=1

PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=Ramon Van Gorkom <Ramon00c00@gmail.com>

# po2lmo is shipped by the luci-base host build; it compiles the po/
# catalog below into a LuCI .lmo file at package install time.
PKG_BUILD_DEPENDS += luci-base/host

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-usteer-pro
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=LuCI usteer-pro app for js based luci
  DEPENDS:=+luci-base +rpcd +usteer-pro
  CONFLICTS:=luci-app-usteer
  PKGARCH:=all
endef

define Package/luci-app-usteer-pro/description
  LuCI status, clients, AP-class policy, profiles and settings page for the
  usteer-pro roaming/band-steering daemon.
endef

define Package/luci-app-usteer-pro/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
rm -f /tmp/luci-indexcache.*
rm -rf /tmp/luci-modulecache/
/etc/init.d/rpcd reload 2>/dev/null
exit 0
endef

define Build/Compile
endef

define Package/luci-app-usteer-pro/install
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) \
		./root/usr/share/luci/menu.d/luci-app-usteer-pro.json \
		$(1)/usr/share/luci/menu.d/

	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) \
		./root/usr/share/rpcd/acl.d/luci-app-usteer-pro.json \
		$(1)/usr/share/rpcd/acl.d/

	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/usteer
	$(INSTALL_DATA) \
		./htdocs/luci-static/resources/view/usteer/usteer.js \
		./htdocs/luci-static/resources/view/usteer/helpers.js \
		$(1)/www/luci-static/resources/view/usteer/

	# LuCI translations: compile po/es/usteer.po into the .lmo catalog the
	# web UI loads from /usr/lib/lua/luci/i18n.
	$(INSTALL_DIR) $(1)/usr/lib/lua/luci/i18n
	$(STAGING_DIR_HOSTPKG)/bin/po2lmo \
		./po/es/usteer.po \
		$(1)/usr/lib/lua/luci/i18n/usteer.es.lmo
endef

$(eval $(call BuildPackage,luci-app-usteer-pro))
