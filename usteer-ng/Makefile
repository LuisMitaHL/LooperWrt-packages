include $(TOPDIR)/rules.mk

#
# usteer-ng - Next Generation OpenWrt AP roaming assist daemon.
#
# Pinned snapshot of NilsRo/usteer-ng development (the fork replacing stock
# usteer). Follows the ap-isolation/dhcpoptinj pattern: this feed carries the
# packaging recipe, upstream sources and rootfs files come from the pinned
# commit below. Rebase = bump PKG_SOURCE_VERSION (+ PKG_SOURCE_DATE) when
# upstream development moves. PKG_VERSION is the static base the builder
# HEAD-stamps; it must stay separate from the source pin.
#

PKG_NAME:=usteer-ng
PKG_VERSION:=1.0.2
PKG_RELEASE:=1

PKG_SOURCE_PROTO:=git
PKG_SOURCE_URL:=https://github.com/NilsRo/usteer-ng.git
PKG_SOURCE_DATE:=2026-12-10
PKG_SOURCE_VERSION:=b9012967c2765c87b920d02028ffdb58689bf640

PKG_MIRROR_HASH:=skip

PKG_MAINTAINER:=Nils Hendrik Rottgardt <n.rottgardt@gmail.com>
PKG_LICENSE:=GPL-2.0-only
PKG_BUILD_DEPENDS:=libpcap
PKG_BUILD_PARALLEL:=1

include $(INCLUDE_DIR)/package.mk
include $(INCLUDE_DIR)/cmake.mk

define Package/usteer-ng
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=Wireless
  DEPENDS:=+libubox +libubus +libblobmsg-json +libnl-tiny
  TITLE:=Usteer - Next Generation OpenWrt AP roaming assist daemon
  PROVIDES:=usteer $(PKG_NAME)
  REPLACES:=usteer
  URL:=https://github.com/NilsRo/usteer-ng/
endef

define Package/usteer-ng/description
  Usteer-ng is a fork of the OpenWrt usteer roaming daemon with additional
  band steering, probe steering and 802.11k/v/r improvements. It replaces
  the stock usteer package and provides the same usteer service config.
endef

define Package/usteer-ng/conffiles
/etc/config/usteer
endef

define Package/usteer-ng/install
	$(INSTALL_DIR) $(1)/sbin $(1)/etc/init.d $(1)/etc/config
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/usteerd $(1)/sbin/usteerd
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/openwrt/usteer-ng/files/etc/init.d/usteer $(1)/etc/init.d/usteer
	$(INSTALL_CONF) $(PKG_BUILD_DIR)/openwrt/usteer-ng/files/etc/config/usteer $(1)/etc/config/usteer
endef

$(eval $(call BuildPackage,usteer-ng))
