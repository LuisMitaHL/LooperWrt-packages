include $(TOPDIR)/rules.mk

#
# usteer-pro - AP roaming assist daemon.
#
# Pinned snapshot of LuisMitaHL/usteer-pro development (independent usteer-pro
# daemon). Follows the ap-isolation/dhcpoptinj pattern: this feed carries the
# packaging recipe; upstream sources and rootfs files come from the pinned commit
# below. Rebase = bump PKG_SOURCE_VERSION (+ PKG_SOURCE_DATE) when the fork
# moves. PKG_VERSION is the static base the builder HEAD-stamps; it must stay
# separate from the source pin.
#

PKG_NAME:=usteer-pro
PKG_VERSION:=2.0.0
PKG_RELEASE:=3

PKG_SOURCE_PROTO:=git
PKG_SOURCE_URL:=https://github.com/LuisMitaHL/usteer-pro.git
PKG_SOURCE_DATE:=2026-12-22
PKG_SOURCE_VERSION:=2ddf7fea1d202fea89cf3a02cac6707e442552f4

PKG_MIRROR_HASH:=skip

PKG_MAINTAINER:=Nils Hendrik Rottgardt <n.rottgardt@gmail.com>
PKG_LICENSE:=GPL-2.0-only
PKG_BUILD_DEPENDS:=libpcap
PKG_BUILD_PARALLEL:=1

include $(INCLUDE_DIR)/package.mk
include $(INCLUDE_DIR)/cmake.mk

define Package/usteer-pro
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=Wireless
  DEPENDS:=+libubox +libubus +libblobmsg-json +libnl-tiny
  TITLE:=Usteer Pro - OpenWrt AP roaming assist daemon
  CONFLICTS:=usteer
  URL:=https://github.com/LuisMitaHL/usteer-pro/
endef

define Package/usteer-pro/description
  Usteer Pro is an independent OpenWrt roaming and client-steering daemon
  forked from usteer-ng, with automatic radio discovery, policy profiles,
  AP classes/roles and 802.11k/v steering. It uses its own usteer-pro service
  and configuration namespace.
endef

define Package/usteer-pro/conffiles
/etc/config/usteer-pro
endef

define Package/usteer-pro/install
	$(INSTALL_DIR) $(1)/usr/sbin $(1)/etc/init.d $(1)/etc/config
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/usteer-pro $(1)/usr/sbin/usteer-pro
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/openwrt/usteer-pro/files/etc/init.d/usteer-pro $(1)/etc/init.d/usteer-pro
	$(INSTALL_CONF) $(PKG_BUILD_DIR)/openwrt/usteer-pro/files/etc/config/usteer-pro $(1)/etc/config/usteer-pro
endef

$(eval $(call BuildPackage,usteer-pro))
