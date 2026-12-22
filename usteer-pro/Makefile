include $(TOPDIR)/rules.mk

#
# usteer-pro - AP roaming assist daemon.
#
# Pinned snapshot of LuisMitaHL/usteer-pro development (the fork replacing
# stock usteer). Follows the ap-isolation/dhcpoptinj pattern: this feed carries
# the packaging recipe, upstream sources and rootfs files come from the pinned
# commit below. Rebase = bump PKG_SOURCE_VERSION (+ PKG_SOURCE_DATE) when the
# fork moves. PKG_VERSION is the static base the builder HEAD-stamps; it must
# stay separate from the source pin.
#

PKG_NAME:=usteer-pro
PKG_VERSION:=1.0.3
PKG_RELEASE:=1

PKG_SOURCE_PROTO:=git
PKG_SOURCE_URL:=https://github.com/LuisMitaHL/usteer-pro.git
PKG_SOURCE_DATE:=2026-12-22
PKG_SOURCE_VERSION:=c59ab2ac88ca0a820115bdfb6f99f8d17373853b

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
  PROVIDES:=usteer $(PKG_NAME)
  REPLACES:=usteer
  URL:=https://github.com/LuisMitaHL/usteer-pro/
endef

define Package/usteer-pro/description
  Usteer Pro is a fork of the OpenWrt usteer roaming daemon with additional
  band steering, probe steering, AP class policy and 802.11k/v/r improvements.
  It replaces the stock usteer package and provides the same usteer service
  config.
endef

define Package/usteer-pro/conffiles
/etc/config/usteer
endef

define Package/usteer-pro/install
	$(INSTALL_DIR) $(1)/sbin $(1)/etc/init.d $(1)/etc/config
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/usteerd $(1)/sbin/usteerd
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/openwrt/usteer-ng/files/etc/init.d/usteer $(1)/etc/init.d/usteer
	$(INSTALL_CONF) $(PKG_BUILD_DIR)/openwrt/usteer-ng/files/etc/config/usteer $(1)/etc/config/usteer
endef

$(eval $(call BuildPackage,usteer-pro))
