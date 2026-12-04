import React, { type ReactNode } from 'react';
import { Dimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { spacing } from '../../theme/spacing';

export interface BentoGridProps {
  children: ReactNode;
  columns?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  width?: number;
}

export function BentoGrid({
  children,
  columns,
  style,
  testID,
  width,
}: BentoGridProps) {
  const viewportWidth = width ?? Dimensions.get('window').width;
  const resolvedColumns =
    columns ??
    (viewportWidth < 360 ? 1 : viewportWidth < 768 ? 2 : 3);
  return (
    <View
      testID={testID}
      style={[
        {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: spacing.x3,
        },
        style,
      ]}
      {...({ accessibilityRole: 'list' } as object)}
    >
      {React.Children.map(children, (child, index) => (
        <View
          key={index}
          accessibilityRole="listitem"
          style={{
            width:
              resolvedColumns === 1
                ? '100%'
                : `${100 / resolvedColumns}%`,
            paddingRight: spacing.x1,
            paddingBottom: spacing.x1,
          }}
        >
          {child}
        </View>
      ))}
    </View>
  );
}
