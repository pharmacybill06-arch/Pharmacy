import { Collapsible } from '@/components/collapsible.js';
import {
    ScrollView,
    StyleSheet,
    View,
    Text,
} from 'react-native';
import { Colors, FontSize, Radius } from '@/constants/theme';

export default function OcrReferenceSection({
  ocrText,
}) {
  return (
    <View style={styles.section}>
      <Collapsible title="Scanned Bill Text (Reference Only)">
        <View style={styles.ocrContainer}>
          <Text style={styles.ocrLabel}>
            Upar ki entries isse mila kar dekhein. Isme galti ho sakti hai.
          </Text>
          <View style={styles.ocrText}>
            <ScrollView nestedScrollEnabled={true}>
              <Text style={styles.ocrContent}>{ocrText}</Text>
            </ScrollView>
          </View>
        </View>
      </Collapsible>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: 20,
  },
  ocrContainer: {
    paddingTop: 12,
    gap: 12,
  },
  ocrLabel: {
    fontSize: FontSize.body,
    color: Colors.light.textMuted,
    fontStyle: 'italic',
  },
  ocrText: {
    maxHeight: 200,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 12,
    overflow: 'hidden',
  },
  ocrContent: {
    fontSize: FontSize.small,
    color: Colors.light.textMuted,
  },
});
