#
# Copyright (C) 2021 CZ.NIC, z. s. p. o. (https://www.nic.cz/)
#
# This is free software, licensed under the GNU General Public License v2.
# See /LICENSE for more information.
#

include $(TOPDIR)/rules.mk

PKG_NAME:=tailscale-lite
PKG_VERSION:=1.106.6
PKG_RELEASE:=1

# Same upstream tarball as the full tailscale override. PKG_SOURCE keeps the
# upstream top-level directory name (tailscale-1.106.6) because OpenWrt unpacks
# tarballs into PKG_BUILD_DIR/.. and expects that directory; the two packages
# CONFLICT and are never selected in one image.
PKG_SOURCE:=tailscale-$(PKG_VERSION).tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/tailscale/tailscale/tar.gz/v$(PKG_VERSION)?
PKG_HASH:=cf9175a76c7167d0bd11d95b084cd896925ed04c48536df7031004345362e18d

PKG_MAINTAINER:=Zephyr Lykos <self@mochaa.ws>, \
		Sandro Jäckel <sandro.jaeckel@gmail.com>
PKG_LICENSE:=BSD-3-Clause
PKG_LICENSE_FILES:=LICENSE
PKG_CPE_ID:=cpe:/a:tailscale:tailscale

PKG_BUILD_DIR:=$(BUILD_DIR)/tailscale-$(PKG_VERSION)
# v1.106.6 go.mod requires go >= 1.27.4, but the openwrt-25.12 feed default
# (GO_DEFAULT_VERSION) is still 1.26 and golang-package.mk pins
# GOTOOLCHAIN=local, so the generic golang/host would fail. Pin the versioned
# host Go explicitly (same pattern as telegraf); the packages-feed
# golang1.27 Makefile on openwrt-25.12 carries go 1.27.4 since the 2026-11-10
# bump (46d425591, feeds update picks it up).
PKG_BUILD_DEPENDS:=golang1.27/host
PKG_BUILD_PARALLEL:=1
PKG_BUILD_FLAGS:=no-mips16

GO_PKG:=tailscale.com/cmd/tailscaled
# -s -w: drop Go symbol table + DWARF (OpenWrt strips anyway; saves ~20%).
GO_PKG_LDFLAGS:=-s -w -X 'tailscale.com/version.longStamp=$(PKG_VERSION)-$(PKG_RELEASE) (OpenWrt-lite)'
GO_PKG_LDFLAGS_X:=tailscale.com/version.shortStamp=$(PKG_VERSION)
# "lite" feature set for 8 MiB flash / 64 MiB RAM routers. Derived from
# ../tailscale/Makefile's GO_PKG_TAGS by applying exactly these deltas:
#   added:   ts_omit_netstack, ts_omit_dns, ts_omit_debug, ts_omit_health
#   removed: ts_omit_listenrawdisco
# Keep ts_omit_dnsresolvecache absent: dnsresolvecache stays compiled while
# the DNS feature is omitted. On every version bump regenerate the full tag
# set first (see ../tailscale/Makefile), then re-apply this delta — do not let
# the list drift.
#
# Dropped on purpose:
#   netstack    - 100.100.100.100 userspace networking, TCP/HTTP handlers and
#                 gVisor stack (~2.8 MB raw / ~0.57 MB xz on mipsel_24kc).
#                 With ts_omit_netstack, traffic to 100.100.100.100 falls
#                 through to wireguard-go and is dropped (no peer owns it);
#                 the route itself is still installed by ipnlocal (harmless).
#   dns         - MagicDNS / system resolv.conf management (HasDNS=false).
#                 Keeps the router's own dnsmasq in charge instead of pointing
#                 resolv.conf at the omitted userspace resolver. dnsresolvecache
#                 remains enabled to cache successful resolutions for boots
#                 with broken DNS; it only activates inside the DNS resolver
#                 paths that HasDNS gates, so it cannot rewrite resolv.conf.
#   debug       - `tailscale debug` and debug LocalAPI endpoints (not gated:
#                 `tailscaled --cleanup` still works unconditionally, verified
#                 at cmd/tailscaled/tailscaled.go:212). tailscale-route-watchdog
#                 depends on `tailscale debug force-netmap-update`, so do NOT
#                 select the watchdog on images shipping tailscale-lite.
#   health      - status health warnings (small saving).
#
# Kept on purpose: raw-socket disco (listenrawdisco enabled) for robust NAT
# traversal message receipt, udptransport/nattraversal, portmapper
# (NAT-PMP/UPnP), exit node + subnet router + peerAPI/c2n, headscale OIDC
# login (--login-server), CLI, ipnbus (tailscale#20709: `tailscale up` needs
# it to start the backend and surface AuthURL), unixsocketidentity and
# cachenetmap. Measured on mipsel_24kc softfloat with -s -w: 16.7 MB raw /
# 3.84 MB xz (full 1.106.6 with this tree's tags: 21.3 MB raw / 4.75 MB xz).
GO_PKG_TAGS:=ts_include_cli,ts_omit_ace,ts_omit_acme,ts_omit_androidbin,ts_omit_androiddns,ts_omit_appconnectors,ts_omit_aws,ts_omit_bakedroots,ts_omit_bird,ts_omit_captiveportal,ts_omit_capture,ts_omit_cliconndiag,ts_omit_clientmetrics,ts_omit_clientupdate,ts_omit_cloud,ts_omit_colorable,ts_omit_completion,ts_omit_completion_scripts,ts_omit_conn25,ts_omit_connreject,ts_omit_dbus,ts_omit_debugeventbus,ts_omit_debugportmapper,ts_omit_desktop_sessions,ts_omit_doctor,ts_omit_drive,ts_omit_exitnodehealth,ts_omit_favorites,ts_omit_flashappliance,ts_omit_gro,ts_omit_hujsonconf,ts_omit_identityfederation,ts_omit_iptables,ts_omit_kube,ts_omit_linkspeed,ts_omit_linuxdnsfight,ts_omit_logtail,ts_omit_netlog,ts_omit_networkmanager,ts_omit_oauthkey,ts_omit_outboundproxy,ts_omit_portlist,ts_omit_posture,ts_omit_qrcodes,ts_omit_relayserver,ts_omit_remoteconfig,ts_omit_resolved,ts_omit_routecheck,ts_omit_runtimemetrics,ts_omit_sdnotify,ts_omit_serve,ts_omit_serviceclientprefs,ts_omit_ssh,ts_omit_synology,ts_omit_syslog,ts_omit_syspolicy,ts_omit_systray,ts_omit_taildrop,ts_omit_tailnetlock,ts_omit_tap,ts_omit_tpm,ts_omit_tundevstats,ts_omit_useproxy,ts_omit_usermetrics,ts_omit_wakeonlan,ts_omit_webbrowser,ts_omit_webclient,ts_omit_netstack,ts_omit_dns,ts_omit_debug,ts_omit_health

include $(INCLUDE_DIR)/package.mk
include $(TOPDIR)/feeds/packages/lang/golang/golang-package.mk

define Package/tailscale-lite
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=VPN
  TITLE:=Zero config VPN (small-flash build)
  URL:=https://tailscale.com
  DEPENDS:=$(GO_ARCH_DEPENDS) +ca-bundle +kmod-tun
  PROVIDES:=tailscaled
  CONFLICTS:=tailscale
endef

define Package/tailscale-lite/description
  Trimmed tailscale daemon for 8 MiB flash / 64 MiB RAM routers. Drops
  userspace networking (netstack/100.100.100.100), MagicDNS/system DNS,
  debug and health features, while keeping NAT traversal (raw-socket disco,
  UDP/STUN, NAT-PMP/UPnP portmapper), exit nodes, subnet routers and the CLI.
  DNS stays router-managed; persistent DNS resolve caching is retained.
endef

define Package/tailscale-lite/conffiles
/etc/config/tailscale
/etc/tailscale/
endef

define Package/tailscale-lite/install
	$(INSTALL_DIR) $(1)/usr/sbin $(1)/etc/init.d $(1)/etc/config
	$(INSTALL_BIN) $(GO_PKG_BUILD_BIN_DIR)/tailscaled $(1)/usr/sbin
	$(LN) tailscaled $(1)/usr/sbin/tailscale
	$(INSTALL_BIN) ./files/tailscale.init $(1)/etc/init.d/tailscale
	$(INSTALL_DATA) ./files/tailscale.conf $(1)/etc/config/tailscale
endef

$(eval $(call BuildPackage,tailscale-lite))
