include $(TOPDIR)/rules.mk

#
# luci-app-usteer-pro - LuCI web interface for usteer / usteer-pro.
#
# Forked from the stock OpenWrt luci feed (applications/luci-app-usteer) and
# adapted to the flat looperwrt feed layout: luci.mk is not available here, so
# the menu.d/acl.d/htdocs files are installed directly. The po/ directory is
# kept as the translation source for future edits.
#
# HEAD-owned package: PKG_VERSION is the static base that the builder
# HEAD-stamps at build time.
#

PKG_NAME:=luci-app-usteer-pro
PKG_VERSION:=1.0.0
PKG_RELEASE:=1

PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=Ramon Van Gorkom <Ramon00c00@gmail.com>

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-usteer-pro
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=LuCI usteer app for js based luci
  DEPENDS:=+luci-base +rpcd +usteer
  CONFLICTS:=luci-app-usteer
  PKGARCH:=all
endef

define Package/luci-app-usteer-pro/description
  LuCI status, hearing map and configuration page for the usteer
  roaming/band-steering daemon (provided by usteer-pro).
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
		$(1)/www/luci-static/resources/view/usteer/
endef

$(eval $(call BuildPackage,luci-app-usteer-pro))
