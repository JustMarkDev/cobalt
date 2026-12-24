#!/bin/sh
limit=$(cat /sys/fs/cgroup/memory.max 2>/dev/null)
case "$limit" in
  '' | max) ;;
  *) [ -z "$BUN_JSC_forceRAMSize" ] && export BUN_JSC_forceRAMSize="$limit" ;;
esac
exec bun server.ts
