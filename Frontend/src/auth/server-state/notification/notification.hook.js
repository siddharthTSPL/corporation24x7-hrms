import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getNotifications,
  getUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
  clearReadNotifications,
} from "../../api/notification/notification.api";

// Live updates come over Socket.IO (see src/realtime); polling is just a fallback.
const UNREAD_POLL_MS = 60000;

export const useUnreadNotificationCount = (enabled = true) => {
  return useQuery({
    queryKey: ["notifications", "unreadCount"],
    queryFn: getUnreadCount,
    enabled,
    refetchInterval: enabled ? UNREAD_POLL_MS : false,
    refetchOnWindowFocus: true,
    staleTime: 5000,
  });
};

export const useNotifications = (
  { page = 1, limit = 20, filter = "all", type } = {},
  enabled = true,
  options = {},
) => {
  return useQuery({
    queryKey: ["notifications", "list", { page, limit, filter, type }],
    queryFn: () => getNotifications({ page, limit, filter, type }),
    enabled,
    refetchOnWindowFocus: true,
    staleTime: 10000,
    keepPreviousData: true,
    ...options,
  });
};

export const useMarkNotificationAsRead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["markNotificationAsRead"],
    mutationFn: markNotificationAsRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};

export const useMarkAllNotificationsAsRead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["markAllNotificationsAsRead"],
    mutationFn: markAllNotificationsAsRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};

export const useDeleteNotification = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["deleteNotification"],
    mutationFn: deleteNotification,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};

export const useClearReadNotifications = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["clearReadNotifications"],
    mutationFn: clearReadNotifications,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};

// Unread count for one notification type (used for sidebar badges).
// limit: 1 because we only need the total, not the list.
export const useUnreadCountByType = (type) => {
  const { data } = useNotifications({ filter: "unread", type, limit: 1 });
  return data?.pagination?.total ?? 0;
};

export const useMarkTypeAsRead = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (type) => markAllNotificationsAsRead(type),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};
