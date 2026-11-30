import React, { useState } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, Image, ScrollView, KeyboardAvoidingView, Platform, Alert, Modal, TouchableWithoutFeedback } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS } from '../../constants/colors';
import { MaterialIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';
import { AuthStackParamList } from '../../types';
import { API_BASE_URL, ENDPOINTS, buildUrl, useToast } from '../../utils/api';
// ErrorPopup import removed - no popups on signup page
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ErrorHandler, ERROR_CODES, createAppError, handleStorageError } from '../../utils/errorHandler';
import { PRIVACY_POLICY_SECTIONS, TERMS_OF_USE_SECTIONS } from '../../constants/legal';

type SignUpScreenNavigationProp = StackNavigationProp<AuthStackParamList, 'SignUp'>;
type SignUpScreenRouteProp = RouteProp<AuthStackParamList, 'SignUp'>;

export default function SignUpScreen() {
  const navigation = useNavigation<SignUpScreenNavigationProp>();
  const route = useRoute<SignUpScreenRouteProp>();
  const toast = useToast();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(route.params?.prefillEmail?.trim() ?? '');
  // Shown when the user landed here automatically because no account exists for
  // the email they tried to log in with. Dismissed once they edit the email.
  const [showAutoSwitchBanner, setShowAutoSwitchBanner] = useState(!!route.params?.autoSwitched);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [showError, setShowError] = useState(false);
  const [errors, setErrors] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [hasAcceptedLegal, setHasAcceptedLegal] = useState(false);
  const [consentError, setConsentError] = useState('');
  const [isPrivacyModalVisible, setIsPrivacyModalVisible] = useState(false);
  const [isTermsModalVisible, setIsTermsModalVisible] = useState(false);
  // Error popup removed - no popups on signup page

  const validateEmail = (email: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  const validatePassword = (password: string) => {
    // At least 8 characters, 1 uppercase, 1 lowercase, 1 number
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
    return passwordRegex.test(password);
  };

  const validateForm = () => {
    const newErrors = {
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      confirmPassword: '',
    };

    let isValid = true;

    if (!firstName.trim()) {
      setErrorMessage('First name is required');
      setShowError(true);
      newErrors.firstName = 'First name is required';
      isValid = false;
    }

    if (!lastName.trim()) {
      setErrorMessage('Last name is required');
      setShowError(true);
      newErrors.lastName = 'Last name is required';
      isValid = false;
    }

    // Trim email for validation
    const trimmedEmail = email.trim();
    
    if (!trimmedEmail) {
      setErrorMessage('Email is required');
      setShowError(true);
      newErrors.email = 'Email is required';
      isValid = false;
    } else if (!validateEmail(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address');
      setShowError(true);
      newErrors.email = 'Please enter a valid email address';
      isValid = false;
    }

    if (!password) {
      setErrorMessage('Password is required');
      setShowError(true);
      newErrors.password = 'Password is required';
      isValid = false;
    } else if (!validatePassword(password)) {
      setErrorMessage('Password must be at least 8 characters and contain uppercase, lowercase, and numbers');
      setShowError(true);
      newErrors.password = 'Password must be at least 8 characters and contain uppercase, lowercase, and numbers';
      isValid = false;
    }

    if (!confirmPassword) {
      setErrorMessage('Please confirm your password');
      setShowError(true);
      newErrors.confirmPassword = 'Please confirm your password';
      isValid = false;
    } else if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match');
      setShowError(true);
      newErrors.confirmPassword = 'Passwords do not match';
      // Clear only the confirm field so the user must retype it; leave password intact.
      setConfirmPassword('');
      isValid = false;
    }

    if (!hasAcceptedLegal) {
      setConsentError('Please agree to the Privacy Policy and Terms of Use to continue');
      setShowError(true);
      isValid = false;
    } else {
      setConsentError('');
    }

    setErrors(newErrors);
    return isValid;
  };

  const handleSignUp = async () => {
    if (!validateForm()) {
      return;
    }

    setIsLoading(true);

    try {
      // Create basic user account with minimal info
      const userData = {
        name: firstName,
        surname: lastName,
        email: email.trim(), // 🔥 FIX: Trim email before sending to backend
        password,
        status: 'active',
        termsAccepted: hasAcceptedLegal,
        privacyAccepted: hasAcceptedLegal,
        legalAcceptedAt: new Date().toISOString(),
      };

      const response = await fetch(buildUrl(ENDPOINTS.ADD_USER), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(userData),
      });

      if (!response.ok) {
        const errorData = await response.json();
        
        // Handle specific signup errors
        if (response.status === 409) {
          // User already exists - show specific error
          setErrors(prev => ({ ...prev, email: 'Email already exists' }));
          toast.error('Email Already Exists', errorData.message || 'An account with this email already exists. Please sign in instead.');
          setErrorMessage(errorData.message || 'Email already exists');
        } else if (response.status === 400) {
          // Validation errors (invalid email, weak password, etc.)
          if (errorData.code === 'INVALID_EMAIL') {
            setErrors(prev => ({ ...prev, email: 'Invalid email format' }));
            toast.error('Invalid Email', errorData.message);
          } else if (errorData.code === 'WEAK_PASSWORD') {
            setErrors(prev => ({ ...prev, password: 'Password too weak' }));
            toast.error('Weak Password', errorData.message);
          } else {
            toast.error('Validation Error', errorData.message || 'Please check your input and try again.');
          }
          setErrorMessage(errorData.message || 'Validation error');
        } else if (response.status >= 500) {
          // Server error - don't retry automatically for signup
          toast.error('Server Error', 'Unable to create account. Please try again later.');
          setErrorMessage('Server error occurred');
        } else {
          // Other API errors
          toast.error('Sign Up Failed', errorData.message || 'Failed to create account. Please try again.');
          setErrorMessage(errorData.message || 'Failed to create account');
        }
        setShowError(true);
        return;
      }

      const data = await response.json();
      const userId = data.userId;

      // Store temporary auth state with error handling
      try {
        await AsyncStorage.setItem('tempUserId', userId);
        await AsyncStorage.setItem('tempUserEmail', email);
      } catch (storageError) {
        await handleStorageError(storageError);
        // Continue anyway - user can still proceed
      }
      
      // Show success toast and navigate to complete profile
      toast.success('Account Created!', 'Welcome! Please complete your profile to get started.');
      navigation.navigate('CompleteProfile', { userId });
      
    } catch (error) {
      console.error('SignUp: Error during signup:', error);
      
      // Handle network errors with toast
      if (error instanceof TypeError && error.message.includes('fetch')) {
        console.error('SignUp: Network error:', error);
        setErrors(prev => ({ ...prev, email: 'Network error' }));
        toast.error('Network Error', 'Unable to connect to server. Please check your internet connection');
      } else {
        // Handle other errors with toast
        console.error('SignUp: Other error:', error);
        setErrors(prev => ({ ...prev, email: 'Signup failed' }));
        toast.error('Sign Up Failed', 'An error occurred during signup. Please try again');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* ErrorPopup removed - no popups on signup page */}
      
      <KeyboardAvoidingView 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView 
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={styles.stepIndicator}>
            <View style={styles.stepActive}>
              <Text style={styles.stepActiveText}>1</Text>
            </View>
            <View style={styles.stepLine} />
            <View style={styles.stepInactive}>
              <Text style={styles.stepInactiveText}>2</Text>
            </View>
          </View>
          
          <Text style={styles.title}>Create Account</Text>
          <Text style={styles.subtitle}>Basic Information</Text>
          
          <TextInput
            style={[styles.input, errors.firstName ? styles.inputError : null]}
            placeholder="First name"
            value={firstName}
            onChangeText={(text) => {
              setFirstName(text);
              setErrors(prev => ({ ...prev, firstName: '' }));
            }}
            placeholderTextColor="#999"
          />
          {errors.firstName ? <Text style={styles.errorText}>{errors.firstName}</Text> : null}

          <TextInput
            style={[styles.input, errors.lastName ? styles.inputError : null]}
            placeholder="Last name"
            value={lastName}
            onChangeText={(text) => {
              setLastName(text);
              setErrors(prev => ({ ...prev, lastName: '' }));
            }}
            placeholderTextColor="#999"
          />
          {errors.lastName ? <Text style={styles.errorText}>{errors.lastName}</Text> : null}

          <TextInput
            style={[styles.input, errors.email ? styles.inputError : null]}
            placeholder="Email"
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              setErrors(prev => ({ ...prev, email: '' }));
              // Editing the email dismisses the auto-switch indicator.
              if (showAutoSwitchBanner) setShowAutoSwitchBanner(false);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholderTextColor="#999"
          />
          {errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}

          {showAutoSwitchBanner ? (
            <View style={styles.autoSwitchBanner}>
              <MaterialIcons name="info-outline" size={18} color={COLORS.primary} style={styles.autoSwitchIcon} />
              <Text style={styles.autoSwitchText}>
                No account found for this email. Fill in the details below to create one.
              </Text>
            </View>
          ) : null}

          <View style={styles.passwordContainer}>
            <TextInput
              style={[styles.input, styles.passwordInput, errors.password ? styles.inputError : null]}
              placeholder="Password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                setErrors(prev => ({ ...prev, password: '' }));
              }}
              secureTextEntry={!showPassword}
              placeholderTextColor="#999"
            />
            <TouchableOpacity 
              style={styles.eyeIcon}
              onPress={() => setShowPassword(!showPassword)}
            >
              <MaterialIcons 
                name={showPassword ? "visibility" : "visibility-off"} 
                size={24} 
                color="#999" 
              />
            </TouchableOpacity>
          </View>
          {errors.password ? <Text style={styles.errorText}>{errors.password}</Text> : null}

          <View style={styles.passwordContainer}>
            <TextInput
              style={[styles.input, styles.passwordInput, errors.confirmPassword ? styles.inputError : null]}
              placeholder="Confirm Password"
              value={confirmPassword}
              onChangeText={(text) => {
                setConfirmPassword(text);
                setErrors(prev => ({ ...prev, confirmPassword: '' }));
              }}
              secureTextEntry={!showConfirmPassword}
              placeholderTextColor="#999"
            />
            <TouchableOpacity
              style={styles.eyeIcon}
              onPress={() => setShowConfirmPassword(!showConfirmPassword)}
            >
              <MaterialIcons
                name={showConfirmPassword ? "visibility" : "visibility-off"}
                size={24}
                color="#999"
              />
            </TouchableOpacity>
          </View>
          {errors.confirmPassword ? <Text style={styles.errorText}>{errors.confirmPassword}</Text> : null}

          <View style={styles.consentContainer}>
            <TouchableOpacity
              style={styles.checkboxTouchable}
              onPress={() => {
                setHasAcceptedLegal(prev => {
                  const nextValue = !prev;
                  if (nextValue) {
                    setConsentError('');
                  }
                  return nextValue;
                });
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: hasAcceptedLegal }}
              accessibilityLabel="Agree to Privacy Policy and Terms of Use"
            >
              <View style={[styles.checkbox, hasAcceptedLegal && styles.checkboxChecked]}>
                {hasAcceptedLegal ? (
                  <MaterialIcons name="check" size={18} color={COLORS.white} />
                ) : null}
              </View>
              <Text style={styles.consentText}>
                I agree to the{' '}
                <Text
                  style={styles.linkText}
                  onPress={(event) => {
                    event.stopPropagation();
                    setIsPrivacyModalVisible(true);
                  }}
                >
                  Privacy Policy
                </Text>{' '}
                and{' '}
                <Text
                  style={styles.linkText}
                  onPress={(event) => {
                    event.stopPropagation();
                    setIsTermsModalVisible(true);
                  }}
                >
                  Terms of Use
                </Text>
                .
              </Text>
            </TouchableOpacity>
            {consentError ? <Text style={styles.consentError}>{consentError}</Text> : null}
          </View>

          <TouchableOpacity 
            style={[styles.signUpButton, isLoading && styles.disabledButton]}
            onPress={handleSignUp}
            disabled={isLoading}
          >
            <Text style={styles.signUpButtonText}>
              {isLoading ? 'Creating Account...' : 'Continue to Step 2'}
            </Text>
          </TouchableOpacity>

          <View style={styles.signInContainer}>
            <Text style={styles.signInText}>Already have an account? </Text>
            <TouchableOpacity onPress={() => navigation.navigate('SignIn')}>
              <Text style={styles.signInLink}>Sign In</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.bottomPadding} />
        </ScrollView>

        {Platform.OS === 'android' && (
          <LinearGradient
            colors={['transparent', COLORS.white]}
            style={styles.fadeEffect}
            pointerEvents="none"
          />
        )}
      </KeyboardAvoidingView>

      <Modal
        animationType="slide"
        transparent
        visible={isPrivacyModalVisible}
        onRequestClose={() => setIsPrivacyModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsPrivacyModalVisible(false)}
        >
          <TouchableWithoutFeedback>
            <View style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Privacy Policy</Text>
                <TouchableOpacity
                  style={styles.modalCloseButton}
                  onPress={() => setIsPrivacyModalVisible(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close Privacy Policy"
                >
                  <MaterialIcons name="close" size={24} color="#333" />
                </TouchableOpacity>
              </View>
              <ScrollView
                style={styles.modalScrollView}
                contentContainerStyle={styles.modalScrollContent}
                showsVerticalScrollIndicator={false}
              >
                {PRIVACY_POLICY_SECTIONS.map(section => (
                  <View key={section.heading} style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>{section.heading}</Text>
                    {section.body.map((paragraph, index) => (
                      <Text key={`${section.heading}-body-${index}`} style={styles.modalParagraph}>
                        {paragraph}
                      </Text>
                    ))}
                    {section.bullets?.map((bullet, index) => (
                      <Text key={`${section.heading}-bullet-${index}`} style={styles.modalBullet}>
                        - {bullet}
                      </Text>
                    ))}
                  </View>
                ))}
              </ScrollView>
            </View>
          </TouchableWithoutFeedback>
        </TouchableOpacity>
      </Modal>

      <Modal
        animationType="slide"
        transparent
        visible={isTermsModalVisible}
        onRequestClose={() => setIsTermsModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsTermsModalVisible(false)}
        >
          <TouchableWithoutFeedback>
            <View style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Terms of Use</Text>
                <TouchableOpacity
                  style={styles.modalCloseButton}
                  onPress={() => setIsTermsModalVisible(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close Terms of Use"
                >
                  <MaterialIcons name="close" size={24} color="#333" />
                </TouchableOpacity>
              </View>
              <ScrollView
                style={styles.modalScrollView}
                contentContainerStyle={styles.modalScrollContent}
                showsVerticalScrollIndicator={false}
              >
                {TERMS_OF_USE_SECTIONS.map(section => (
                  <View key={section.heading} style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>{section.heading}</Text>
                    {section.body.map((paragraph, index) => (
                      <Text key={`${section.heading}-body-${index}`} style={styles.modalParagraph}>
                        {paragraph}
                      </Text>
                    ))}
                    {section.bullets?.map((bullet, index) => (
                      <Text key={`${section.heading}-bullet-${index}`} style={styles.modalBullet}>
                        - {bullet}
                      </Text>
                    ))}
                  </View>
                ))}
              </ScrollView>
            </View>
          </TouchableWithoutFeedback>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingTop: 60,
    paddingBottom: 100,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    marginBottom: 8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 18,
    color: '#666',
    marginBottom: 30,
    textAlign: 'center',
  },
  stepIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    marginTop: 10,
  },
  stepActive: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepActiveText: {
    color: COLORS.white,
    fontWeight: 'bold',
    fontSize: 16,
  },
  stepInactive: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E0E0E0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepInactiveText: {
    color: '#999',
    fontWeight: 'bold',
    fontSize: 16,
  },
  stepLine: {
    width: 60,
    height: 2,
    backgroundColor: '#E0E0E0',
    marginHorizontal: 10,
  },
  input: {
    backgroundColor: '#F5F5F5',
    borderRadius: 25,
    padding: 15,
    marginBottom: 15,
    fontSize: 16,
  },
  uploadSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
  },
  uploadLabel: {
    flex: 1,
    fontSize: 16,
    color: '#666',
  },
  uploadButton: {
    backgroundColor: COLORS.primary,
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  signUpButton: {
    backgroundColor: '#1E1B4B',
    borderRadius: 25,
    padding: 15,
    alignItems: 'center',
    marginTop: 20,
  },
  signUpButtonText: {
    color: COLORS.white,
    fontSize: 18,
    fontWeight: 'bold',
  },
  signInContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 20,
  },
  signInText: {
    color: '#666',
    fontSize: 16,
  },
  signInLink: {
    color: COLORS.primary,
    fontSize: 16,
  },
  passwordContainer: {
    position: 'relative',
    width: '100%',
    marginBottom: 15,
  },
  passwordInput: {
    marginBottom: 0,
    paddingRight: 50,
  },
  eyeIcon: {
    position: 'absolute',
    right: 15,
    top: 12,
    padding: 5,
  },
  keyboardView: {
    flex: 1,
  },
  bottomPadding: {
    height: 50,
  },
  fadeEffect: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 40,
    zIndex: 1,
  },
  profilePreview: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  inputError: {
    borderColor: 'red',
    borderWidth: 1,
  },
  errorText: {
    color: 'red',
    fontSize: 12,
    marginTop: -10,
    marginBottom: 10,
    marginLeft: 15,
  },
  autoSwitchBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 75, 110, 0.12)',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 15,
  },
  autoSwitchIcon: {
    marginRight: 8,
  },
  autoSwitchText: {
    flex: 1,
    color: COLORS.primary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  consentContainer: {
    marginTop: 10,
  },
  checkboxTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#C5C5C5',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    backgroundColor: COLORS.white,
  },
  checkboxChecked: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  consentText: {
    flex: 1,
    color: '#333',
    fontSize: 14,
    lineHeight: 20,
  },
  linkText: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  consentError: {
    color: 'red',
    fontSize: 12,
    marginTop: 8,
    marginLeft: 36,
  },
  disabledButton: {
    backgroundColor: '#999',
    opacity: 0.7,
  },
  imageSection: {
    backgroundColor: '#f5f5f5',
    borderRadius: 15,
    padding: 15,
    marginVertical: 15,
  },
  sectionHeader: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 5,
  },
  sectionDescription: {
    fontSize: 14,
    color: '#777',
    marginBottom: 15,
  },
  imageButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  imageButton: {
    width: 130,
    height: 130,
    borderRadius: 15,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ddd',
    overflow: 'hidden',
  },
  imagePlaceholder: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePlaceholderText: {
    marginTop: 10,
    color: '#666',
    fontSize: 14,
    textAlign: 'center',
  },
  imagePreview: {
    width: '100%',
    height: '100%',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContainer: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    width: '100%',
    maxHeight: '85%',
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.primary,
    flex: 1,
    marginRight: 12,
  },
  modalCloseButton: {
    padding: 5,
  },
  modalScrollView: {
    marginTop: 10,
  },
  modalScrollContent: {
    paddingBottom: 20,
  },
  modalSection: {
    marginBottom: 16,
  },
  modalSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
    marginBottom: 6,
  },
  modalParagraph: {
    fontSize: 14,
    color: '#333',
    lineHeight: 20,
    marginBottom: 8,
  },
  modalBullet: {
    fontSize: 14,
    color: '#333',
    marginLeft: 12,
    marginBottom: 4,
  },
});