export const commentAuthorName = (comment: any) => String(
  comment?.senderNickname || comment?.senderName || comment?.sender?.nickname || comment?.sender?.name || comment?.senderId || '云湖用户'
)
export const commentAuthorAvatar = (comment: any) => String(
  comment?.senderAvatar || comment?.senderAvatarUrl || comment?.sender?.avatar || comment?.sender?.avatarUrl || comment?.avatar || comment?.avatarUrl || ''
)

