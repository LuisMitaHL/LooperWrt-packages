include $(TOPDIR)/rules.mk

#
# luci-app-usteer - LuCI web interface for usteer / usteer-pro.
#
# Copied from the stock OpenWrt luci feed (applications/luci-app-usteer) and
# adapted to the flat looperwrt feed layout: luci.mk is not available here, so
# the menu.d/acl.d/htdocs files are installed directly. The stock luci feed's
# luci-i18n-usteer-* translation packages still supply the .lmo catalogs; po/
# is kept as the upstream source for future edits.
#
# HEAD-owned package: PKG_VERSION is the static base that the builder
# HEAD-stamps at build time.
#

PKG_NAME:=luci-app-usteer
# Must sort above the stock luci feed's date-based version (26.xxx) so apk
# installs this fork instead of the stock package when both feeds are indexed.
PKG_VERSION:=9999.0.0
PKG_RELEASE:=1

PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=Ramon Van Gorkom <Ramon00c00@gmail.com>

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-usteer
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=LuCI usteer app for js based luci
  DEPENDS:=+luci-base +rpcd +usteer
  PKGARCH:=all
endef

define Package/luci-app-usteer/description
  LuCI status, hearing map and configuration page for the usteer
  roaming/band-steering daemon (provided by usteer-pro).
endef

define Package/luci-app-usteer/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
rm -f /tmp/luci-indexcache.*
rm -rf /tmp/luci-modulecache/
/etc/init.d/rpcd reload 2>/dev/null
exit 0
endef

define Build/Compile
endef

define Package/luci-app-usteer/install
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) \
		./root/usr/share/luci/menu.d/luci-app-usteer.json \
		$(1)/usr/share/luci/menu.d/

	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) \
		./root/usr/share/rpcd/acl.d/luci-app-usteer.json \
		$(1)/usr/share/rpcd/acl.d/

	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/usteer
	$(INSTALL_DATA) \
		./htdocs/luci-static/resources/view/usteer/usteer.js \
		$(1)/www/luci-static/resources/view/usteer/
endef

$(eval $(call BuildPackage,luci-app-usteer))
