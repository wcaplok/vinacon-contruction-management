import { Image, StyleSheet, View } from 'react-native';

export function BrandWordmark() {
  return (
    <View style={styles.viewport}>
      <Image
        source={require('../../assets/vinacon-wordmark.png')}
        style={styles.image}
        resizeMode="stretch"
        accessible
        accessibilityLabel="Logo VINACON"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { width: 73, height: 48, overflow: 'hidden', flexShrink: 0 },
  image: { position: 'absolute', top: 0, left: -24, width: 117, height: 48 },
});
