import React, { createContext, useContext } from 'react';
import {
  Dimensions,
  Platform,
  Pressable as RNPressable,
  ScrollView as RNScrollView,
  Text as RNText,
  TextInput as RNTextInput,
  View as RNView,
  type PressableProps,
  type ScrollViewProps,
  type TextInputProps,
  type TextProps,
  type ViewProps,
} from 'react-native';

type RawStyle = Record<string, unknown>;
export type NativeStyleInput =
  | RawStyle
  | readonly (NativeStyleInput | null | undefined)[]
  | null
  | undefined;

const inheritedTextStyles = createContext<RawStyle[]>([]);

const viewStyleKeys = new Set([
  'alignContent',
  'alignItems',
  'alignSelf',
  'aspectRatio',
  'backfaceVisibility',
  'backgroundColor',
  'borderBottomColor',
  'borderBottomEndRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'borderBottomStartRadius',
  'borderBottomWidth',
  'borderColor',
  'borderEndColor',
  'borderEndWidth',
  'borderLeftColor',
  'borderLeftWidth',
  'borderRadius',
  'borderRightColor',
  'borderRightWidth',
  'borderStartColor',
  'borderStartWidth',
  'borderStyle',
  'borderTopColor',
  'borderTopEndRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderTopStartRadius',
  'borderTopWidth',
  'borderWidth',
  'bottom',
  'display',
  'elevation',
  'end',
  'flex',
  'flexBasis',
  'flexDirection',
  'flexGrow',
  'flexShrink',
  'flexWrap',
  'gap',
  'height',
  'inset',
  'justifyContent',
  'left',
  'margin',
  'marginBottom',
  'marginEnd',
  'marginHorizontal',
  'marginLeft',
  'marginRight',
  'marginStart',
  'marginTop',
  'marginVertical',
  'maxHeight',
  'maxWidth',
  'minHeight',
  'minWidth',
  'opacity',
  'overflow',
  'padding',
  'paddingBottom',
  'paddingEnd',
  'paddingHorizontal',
  'paddingLeft',
  'paddingRight',
  'paddingStart',
  'paddingTop',
  'paddingVertical',
  'position',
  'right',
  'rowGap',
  'shadowColor',
  'shadowOffset',
  'shadowOpacity',
  'shadowRadius',
  'start',
  'top',
  'transform',
  'width',
  'zIndex',
]);

const textStyleKeys = new Set([
  'alignSelf',
  'backgroundColor',
  'borderBottomColor',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'borderBottomWidth',
  'borderColor',
  'borderLeftColor',
  'borderLeftWidth',
  'borderRadius',
  'borderRightColor',
  'borderRightWidth',
  'borderTopColor',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderTopWidth',
  'borderWidth',
  'color',
  'height',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginTop',
  'maxHeight',
  'maxWidth',
  'minHeight',
  'minWidth',
  'opacity',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'textAlignVertical',
  'textAlign',
  'textAlignVertical',
  'textDecorationColor',
  'textDecorationLine',
  'textDecorationStyle',
  'textShadowColor',
  'textShadowOffset',
  'textShadowRadius',
  'textTransform',
  'width',
  'writingDirection',
]);

const inheritedTextStyleKeys = new Set([
  'color',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'textAlign',
  'textAlignVertical',
  'textDecorationColor',
  'textDecorationLine',
  'textDecorationStyle',
  'textShadowColor',
  'textShadowOffset',
  'textShadowRadius',
  'textTransform',
  'writingDirection',
]);

interface StyledViewProps extends Omit<ViewProps, 'style'> {
  style?: NativeStyleInput;
}

interface StyledTextProps extends Omit<TextProps, 'style'> {
  style?: NativeStyleInput;
}

interface StyledPressableProps extends Omit<PressableProps, 'style'> {
  style?: NativeStyleInput;
}

interface StyledScrollViewProps extends Omit<ScrollViewProps, 'style'> {
  style?: NativeStyleInput;
}

interface StyledTextInputProps extends Omit<TextInputProps, 'style'> {
  style?: NativeStyleInput;
}

export function View({ style, ...props }: StyledViewProps) {
  const parents = useContext(inheritedTextStyles);
  const nativeStyle = toNativeStyle(style, 'view');
  return (
    <inheritedTextStyles.Provider
      value={[...parents, inheritedStyle(style)]}
    >
      <RNView {...props} style={nativeStyle} />
    </inheritedTextStyles.Provider>
  );
}

export function ScrollView({ style, ...props }: StyledScrollViewProps) {
  const parents = useContext(inheritedTextStyles);
  const contentStyle = toNativeStyle(style, 'view');
  const webScrollStyle = { ...contentStyle };
  const webContentStyle: RawStyle = {};
  for (const key of ['alignItems', 'justifyContent'] as const) {
    if (key in webScrollStyle) {
      webContentStyle[key] = webScrollStyle[key];
      delete webScrollStyle[key];
    }
  }
  return (
    <inheritedTextStyles.Provider
      value={[...parents, inheritedStyle(style)]}
    >
      <RNScrollView
        keyboardShouldPersistTaps="handled"
        {...props}
        style={Platform.OS === 'web' ? webScrollStyle : { flex: 1 }}
        contentContainerStyle={
          Platform.OS === 'web'
            ? [props.contentContainerStyle, webContentStyle]
            : [props.contentContainerStyle, contentStyle]
        }
      />
    </inheritedTextStyles.Provider>
  );
}

export function Text({ style, numberOfLines, ...props }: StyledTextProps) {
  const parents = useContext(inheritedTextStyles);
  const raw = flattenStyle(style);
  const lines =
    numberOfLines ??
    (raw.whiteSpace === 'nowrap' && raw.textOverflow === 'ellipsis'
      ? 1
      : undefined);
  return (
    <RNText
      {...props}
      numberOfLines={lines}
      ellipsizeMode={raw.textOverflow === 'ellipsis' ? 'tail' : undefined}
      style={[
        ...parents.map((parent) => toNativeStyle(parent, 'text')),
        toNativeStyle(style, 'text'),
      ]}
    />
  );
}

export function Pressable({ style, hitSlop, ...props }: StyledPressableProps) {
  const parents = useContext(inheritedTextStyles);
  const textStyle = inheritedStyle(style);
  const targetExpansion = 8;
  return (
    <inheritedTextStyles.Provider value={[...parents, textStyle]}>
      <RNPressable
        {...props}
        hitSlop={
          hitSlop ?? {
            top: targetExpansion,
            right: targetExpansion,
            bottom: targetExpansion,
            left: targetExpansion,
          }
        }
        style={toNativeStyle(style, 'view')}
      />
    </inheritedTextStyles.Provider>
  );
}

export function TextInput({ style, ...props }: StyledTextInputProps) {
  return <RNTextInput {...props} style={toNativeStyle(style, 'text')} />;
}

function toNativeStyle(
  input: NativeStyleInput,
  kind: 'view' | 'text',
): Record<string, unknown> {
  const raw = flattenStyle(input);
  if (Platform.OS === 'web') return raw;

  const output: Record<string, unknown> = {};
  const keys = kind === 'view' ? viewStyleKeys : textStyleKeys;
  for (const [sourceKey, sourceValue] of Object.entries(raw)) {
    if (sourceValue === undefined || sourceValue === null) continue;
    const key = normalizeKey(sourceKey);
    if (sourceKey === 'border') {
      applyBorder(output, String(sourceValue));
      continue;
    }
    if (sourceKey.startsWith('border')) {
      const side = sourceKey.slice(6);
      if (['Top', 'Right', 'Bottom', 'Left'].includes(side)) {
        applyBorder(output, String(sourceValue), side);
        continue;
      }
    }
    if (kind === 'view' && sourceKey === 'boxShadow') {
      applyBoxShadow(output, String(sourceValue));
      continue;
    }
    if (kind === 'view' && sourceKey === 'gridTemplateColumns') {
      output.flexDirection = 'row';
      output.flexWrap = 'wrap';
      continue;
    }
    if (kind === 'view' && sourceKey === 'inset') {
      Object.assign(output, expandInset(sourceValue));
      continue;
    }
    if (kind === 'view' && sourceKey === 'transform') {
      const transform = normalizeTransform(sourceValue);
      if (transform) output.transform = transform;
      continue;
    }
    if (sourceKey === 'background') {
      if (typeof sourceValue === 'string') output.backgroundColor = sourceValue;
      continue;
    }
    if (sourceKey === 'fontFamily' && kind === 'text') {
      output.fontFamily = firstFontFamily(sourceValue);
      continue;
    }
    if ((sourceKey === 'padding' || sourceKey === 'margin') && typeof sourceValue === 'string') {
      Object.assign(output, expandBox(sourceKey, sourceValue));
      continue;
    }
    if (sourceKey === 'display' && sourceValue === 'inline-flex') {
      output.display = 'flex';
      continue;
    }
    if (sourceKey === 'display' && sourceValue === 'grid') {
      output.display = 'flex';
      output.flexDirection = 'row';
      continue;
    }
    if (sourceKey === 'position' && sourceValue === 'sticky') {
      output.position = 'relative';
      continue;
    }
    if (
      sourceKey === 'letterSpacing' &&
      typeof sourceValue === 'string' &&
      sourceValue.endsWith('em')
    ) {
      const fontSize = numberValue(raw.fontSize) ?? 14;
      output.letterSpacing = Number.parseFloat(sourceValue) * fontSize;
      continue;
    }
    if (
      sourceKey === 'lineHeight' &&
      typeof sourceValue === 'string' &&
      !sourceValue.endsWith('px')
    ) {
      const ratio = Number.parseFloat(sourceValue);
      const fontSize = numberValue(raw.fontSize);
      output.lineHeight =
        Number.isFinite(ratio) && fontSize !== null ? ratio * fontSize : ratio;
      continue;
    }
    if (keys.has(key)) {
      output[key] = normalizeLength(sourceValue);
    }
  }
  return output;
}

function inheritedStyle(input: NativeStyleInput): RawStyle {
  const raw = flattenStyle(input);
  return Object.fromEntries(
    Object.entries(raw).filter(([key]) =>
      inheritedTextStyleKeys.has(normalizeKey(key)),
    ),
  );
}

function flattenStyle(input: NativeStyleInput): RawStyle {
  if (!input) return {};
  if (Array.isArray(input)) {
    return input.reduce<RawStyle>(
      (result, style) => ({ ...result, ...flattenStyle(style) }),
      {},
    );
  }
  return input as RawStyle;
}

function normalizeKey(key: string): string {
  if (key === 'background') return 'backgroundColor';
  return key;
}

function normalizeLength(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const pixelValue = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  if (pixelValue) return Number(pixelValue[1]);
  const viewportValue = /^(-?\d+(?:\.\d+)?)(vh|vw)$/.exec(value.trim());
  if (viewportValue) {
    const dimension =
      viewportValue[2] === 'vh'
        ? Dimensions.get('window').height
        : Dimensions.get('window').width;
    return (Number(viewportValue[1]) / 100) * dimension;
  }
  return value;
}

function numberValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function firstFontFamily(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value
    .split(',')
    .map((family) => family.trim().replace(/^['"]|['"]$/g, ''))
    .find((family) => family.length > 0);
}

function expandBox(kind: 'padding' | 'margin', value: string): RawStyle {
  const parts = value.trim().split(/\s+/).map(normalizeLength);
  const [top, right = top, bottom = top, left = right] = parts;
  return {
    [`${kind}Top`]: top,
    [`${kind}Right`]: right,
    [`${kind}Bottom`]: bottom,
    [`${kind}Left`]: left,
  };
}

function expandInset(value: unknown): RawStyle {
  if (typeof value === 'number') {
    return { top: value, right: value, bottom: value, left: value };
  }
  if (typeof value === 'string') {
    const [top, right = top, bottom = top, left = right] = value
      .trim()
      .split(/\s+/)
      .map(normalizeLength);
    return { top, right, bottom, left };
  }
  return {};
}

function applyBorder(
  output: RawStyle,
  value: string,
  side?: string,
): void {
  const normalizedSide = side
    ? `border${side}`
    : 'border';
  if (value === 'none') {
    output[`${normalizedSide}Width`] = 0;
    return;
  }
  const widthMatch = /(-?\d+(?:\.\d+)?)(?:px)?/.exec(value);
  const colorMatch = /(#[\da-f]{3,8}|rgba?\([^)]*\)|[a-zA-Z]+)$/i.exec(value);
  if (widthMatch) output[`${normalizedSide}Width`] = Number(widthMatch[1]);
  if (colorMatch) output[`${normalizedSide}Color`] = colorMatch[1];
  if (/dashed/.test(value)) output.borderStyle = 'dashed';
  if (/dotted/.test(value)) output.borderStyle = 'dotted';
}

function applyBoxShadow(output: RawStyle, value: string): void {
  const match =
    /(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px(?:\s+(-?\d+(?:\.\d+)?)px)?\s+(rgba?\([^)]*\)|#[\da-f]{3,8})/i.exec(
      value,
    );
  if (!match) return;
  const alphaMatch = /,\s*([\d.]+)\s*\)$/.exec(match[5]);
  output.shadowOffset = {
    width: Number(match[1]),
    height: Number(match[2]),
  };
  output.shadowRadius = Number(match[3]);
  output.shadowColor = alphaMatch ? match[5].replace(/,\s*[\d.]+\s*\)$/, ')') : match[5];
  output.shadowOpacity = alphaMatch ? Number(alphaMatch[1]) : 0.25;
  output.elevation = Math.max(1, Math.round(Number(match[3]) / 3));
}

function normalizeTransform(value: unknown): Array<Record<string, string>> | null {
  if (typeof value !== 'string') return null;
  const rotate = /rotate\((-?\d+(?:\.\d+)?deg)\)/.exec(value);
  return rotate ? [{ rotate: rotate[1] }] : null;
}
