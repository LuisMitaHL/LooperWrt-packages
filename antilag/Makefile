include $(TOPDIR)/rules.mk

#
# antilag - Adaptive CAKE qdisc bandwidth controller (daemon).
#
# git pin of LuisMitaHL/laotrared-openwrt-antilag (the dev repo), following
# the dhcpoptinj/ap-isolation pattern: this feed carries the packaging glue
# only; the daemon sources (src/) and the rootfs files (root/) come from the
# pinned commit below. Rebase = bump PKG_SOURCE_VERSION (+ PKG_SOURCE_DATE).
# PKG_VERSION is the static base the builder HEAD-stamps and must stay
# separate from the pin. The LuCI app is a separate package
# (luci-app-antilag) pinned to the same repo.
#

PKG_NAME    := antilag
PKG_VERSION := 1.0.0
PKG_RELEASE := 13

PKG_SOURCE_PROTO:=git
PKG_SOURCE_URL:=https://github.com/LuisMitaHL/laotrared-openwrt-antilag
PKG_SOURCE_DATE:=2026-12-16
PKG_SOURCE_VERSION:=28aca7b6a5d3e809e4254a6e70896f3d28e806b1

PKG_MIRROR_HASH:=skip

PKG_LICENSE         := GPL-2.0-or-later
PKG_MAINTAINER      := kamikaonashi
PKG_BUILD_PARALLEL  := 1
PKG_BUILD_DEPENDS   := bpf-headers

include $(INCLUDE_DIR)/package.mk
include $(INCLUDE_DIR)/bpf.mk

define Package/antilag
  SECTION  := net
  CATEGORY := Network
  TITLE    := Antilag
  DEPENDS  := +libubox +libubus +libuci +libbpf +kmod-ifb \
              +kmod-sched-cake +kmod-sched-core +kmod-sched-bpf \
              +kmod-inet-diag $(BPF_DEPENDS)
endef

define Package/antilag/description
  Adaptive CAKE qdisc bandwidth controller for OpenWrt.
  Standalone - no sqm-scripts required.

  Supports ICMP Timestamp (type 13) for true per-direction OWD measurement.
  Manages the full IFB + CAKE plumbing lifecycle via netlink.

  Dynamic instances adapt the shaper rate from live OWD measurements.
  Static instances apply a fixed target download/upload rate with no
  reflectors or live changes (the sqm-scripts model), re-applied by an
  iface hotplug hook when the WAN interface comes back up.

  Web UI is provided separately by luci-app-antilag.
endef

define Package/antilag/conffiles
/etc/config/antilag
endef

define Package/antilag/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/rpcd reload
/etc/init.d/antilag enable
/etc/init.d/antilag start
exit 0
endef

define Package/antilag/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/antilag stop
/etc/init.d/antilag disable
exit 0
endef

define Build/Compile
	$(call CompileBPF,$(PKG_BUILD_DIR)/src/antilag_tc.bpf.c)
	$(MAKE) -C $(PKG_BUILD_DIR)/src \
		-f Makefile.local \
		--no-print-directory \
		CC="$(TARGET_CC)" \
		CFLAGS="$(TARGET_CFLAGS) -O2 -pipe -I$(STAGING_DIR)/usr/include" \
		LDFLAGS="$(TARGET_LDFLAGS) -L$(STAGING_DIR)/usr/lib -lubox -lubus -luci -lbpf -lelf -lz"
	$(TARGET_CROSS)strip --strip-unneeded \
		$(PKG_BUILD_DIR)/src/antilag
endef

define Package/antilag/install
	$(INSTALL_DIR) $(1)/usr/sbin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/src/antilag $(1)/usr/sbin/

	$(INSTALL_DIR) $(1)/usr/lib/bpf
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/src/antilag_tc.bpf.o $(1)/usr/lib/bpf/antilag_tc.o

	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/root/etc/init.d/antilag \
		$(1)/etc/init.d/

	$(INSTALL_DIR) $(1)/usr/libexec/rpcd
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/root/usr/libexec/rpcd/luci.antilag \
		$(1)/usr/libexec/rpcd/

	$(INSTALL_DIR) $(1)/etc/config
	$(INSTALL_CONF) $(PKG_BUILD_DIR)/root/etc/config/antilag \
		$(1)/etc/config/

	# iface hotplug hook: re-applies static instances on WAN up/down
	# (same model as sqm-scripts).
	$(INSTALL_DIR) $(1)/etc/hotplug.d/iface
	$(INSTALL_BIN) \
		$(PKG_BUILD_DIR)/root/etc/hotplug.d/iface/25-antilag \
		$(1)/etc/hotplug.d/iface/
endef

$(eval $(call BuildPackage,antilag))
