import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import type { CommunityComment, CommentTargetType } from '../../client/types';
import { KButton, KSkeleton } from '../../components/ui/primitives';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export interface CommunityScreenProps {
  comments: CommunityComment[];
  state: 'loading' | 'empty' | 'offline' | 'error' | 'success';
  error?: string | null;
  targetType: CommentTargetType;
  targetId: string;
  onRefresh?: () => void;
  onPost?: (body: string) => void;
  testID?: string;
}

export function CommunityScreen({
  comments,
  state,
  error,
  targetType,
  targetId,
  onRefresh,
  onPost,
  testID,
}: CommunityScreenProps) {
  const { theme } = useTheme();
  const [body, setBody] = useState('');
  const stateLabel =
    state === 'offline'
      ? 'Offline / queued'
      : state === 'error'
        ? 'Error'
        : state === 'empty'
          ? 'No community posts'
          : 'Community';

  return (
    <View testID={testID}>
      <Text style={[typography.heading, { color: theme.textPrimary }]}>
        {stateLabel}
      </Text>
      {state === 'loading' ? (
        <View testID={`${testID}-loading`} style={{ marginTop: spacing.x3 }}>
          <KSkeleton height={64} />
          <View style={{ height: spacing.x2 }} />
          <KSkeleton height={64} />
        </View>
      ) : null}
      {error ? (
        <Text testID={`${testID}-error`} style={[typography.body, { color: theme.danger, marginTop: spacing.x2 }]}>
          {error}
        </Text>
      ) : null}
      {state === 'offline' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry community sync"
          onPress={onRefresh}
          testID={`${testID}-retry`}
          style={{
            minHeight: touchTargets.minimum,
            marginTop: spacing.x3,
            borderWidth: 1,
            borderColor: theme.warning,
            borderRadius: radii.md,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={[typography.label, { color: theme.warning }]}>Retry sync</Text>
        </Pressable>
      ) : null}

      {state === 'empty' ? (
        <Text testID={`${testID}-empty`} style={[typography.body, { color: theme.textSecondary, marginTop: spacing.x3 }]}>
          No comments for this {targetType}.
        </Text>
      ) : null}

      {comments.map((comment) => (
        <View
          key={comment.comment_id}
          testID={`${testID}-comment-${comment.comment_id}`}
          style={{
            minHeight: touchTargets.minimum,
            marginTop: spacing.x3,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: radii.lg,
            backgroundColor: theme.surface,
            padding: spacing.x3,
          }}
        >
          <Text style={[typography.label, { color: theme.textPrimary }]}>{comment.body}</Text>
          <Text
            style={[
              typography.caption,
              { color: theme.textSecondary, marginTop: spacing.x1, fontVariant: ['tabular-nums'] },
            ]}
          >
            {comment.comment_id}
          </Text>
        </View>
      ))}

      {onPost ? (
        <View style={{ marginTop: spacing.x4 }}>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={`Post to ${targetId}`}
            accessibilityLabel="Community comment"
            testID={`${testID}-input`}
            style={{
              minHeight: touchTargets.minimum,
              borderWidth: 1,
              borderColor: theme.borderStrong,
              borderRadius: radii.md,
              color: theme.textPrimary,
              backgroundColor: theme.surfaceRaised,
              paddingHorizontal: spacing.x3,
            }}
          />
          <View style={{ marginTop: spacing.x2 }}>
            <KButton
              label="Post"
              onPress={() => {
                const trimmed = body.trim();
                if (trimmed) {
                  onPost(trimmed);
                  setBody('');
                }
              }}
              disabled={!body.trim()}
              testID={`${testID}-post`}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}
