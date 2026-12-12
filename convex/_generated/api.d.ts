/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as ResendDoctorEmail from "../ResendDoctorEmail.js";
import type * as ResendOTP from "../ResendOTP.js";
import type * as TelegramOTP from "../TelegramOTP.js";
import type * as WhatsAppOTP from "../WhatsAppOTP.js";
import type * as admin_createClinic from "../admin/createClinic.js";
import type * as admin_createPlatformAdmin from "../admin/createPlatformAdmin.js";
import type * as admin_getDoctor from "../admin/getDoctor.js";
import type * as admin_linkClinic from "../admin/linkClinic.js";
import type * as admin_listClinics from "../admin/listClinics.js";
import type * as admin_listDoctors from "../admin/listDoctors.js";
import type * as admin_rejectDoctor from "../admin/rejectDoctor.js";
import type * as admin_resetTotp from "../admin/resetTotp.js";
import type * as admin_sendDecisionEmail from "../admin/sendDecisionEmail.js";
import type * as admin_setRole from "../admin/setRole.js";
import type * as admin_verifyDoctor from "../admin/verifyDoctor.js";
import type * as aggregates_recalcDay from "../aggregates/recalcDay.js";
import type * as aggregates_resolveUserTimezone from "../aggregates/resolveUserTimezone.js";
import type * as aggregates_scheduleDayRecalc from "../aggregates/scheduleDayRecalc.js";
import type * as ai from "../ai.js";
import type * as auth from "../auth.js";
import type * as badges_checkAndAwardBadges from "../badges/checkAndAwardBadges.js";
import type * as badges_getUnseenBadge from "../badges/getUnseenBadge.js";
import type * as badges_listBadges from "../badges/listBadges.js";
import type * as badges_markBadgeSeen from "../badges/markBadgeSeen.js";
import type * as bloodPressure_countWithoutRecordedAt from "../bloodPressure/countWithoutRecordedAt.js";
import type * as bloodPressure_createReading from "../bloodPressure/createReading.js";
import type * as bloodPressure_deleteReading from "../bloodPressure/deleteReading.js";
import type * as bloodPressure_getAllReadings from "../bloodPressure/getAllReadings.js";
import type * as bloodPressure_getMonthReadings from "../bloodPressure/getMonthReadings.js";
import type * as bloodPressure_getWeekReadings from "../bloodPressure/getWeekReadings.js";
import type * as connect_claimByPhone from "../connect/claimByPhone.js";
import type * as connect_expirePhoneConnections from "../connect/expirePhoneConnections.js";
import type * as connect_utils_claimHook from "../connect/utils/claimHook.js";
import type * as connect_utils_codeHash from "../connect/utils/codeHash.js";
import type * as connect_utils_connectHmac from "../connect/utils/connectHmac.js";
import type * as connect_utils_convertConnection from "../connect/utils/convertConnection.js";
import type * as connect_utils_findPatientByPhone from "../connect/utils/findPatientByPhone.js";
import type * as connect_utils_lifecycle from "../connect/utils/lifecycle.js";
import type * as crons from "../crons.js";
import type * as doctor_auth_beginTotpEnrollment from "../doctor/auth/beginTotpEnrollment.js";
import type * as doctor_auth_completeRegistration from "../doctor/auth/completeRegistration.js";
import type * as doctor_auth_confirmTotpEnrollment from "../doctor/auth/confirmTotpEnrollment.js";
import type * as doctor_auth_getMyStage from "../doctor/auth/getMyStage.js";
import type * as doctor_auth_recordSessionStart from "../doctor/auth/recordSessionStart.js";
import type * as doctor_auth_recordSignOut from "../doctor/auth/recordSignOut.js";
import type * as doctor_auth_verifyTotp from "../doctor/auth/verifyTotp.js";
import type * as doctor_checkAuthLimit from "../doctor/checkAuthLimit.js";
import type * as doctor_connect_applySendResult from "../doctor/connect/applySendResult.js";
import type * as doctor_connect_cancel from "../doctor/connect/cancel.js";
import type * as doctor_connect_confirmPhone from "../doctor/connect/confirmPhone.js";
import type * as doctor_connect_getConnection from "../doctor/connect/getConnection.js";
import type * as doctor_connect_issueCode from "../doctor/connect/issueCode.js";
import type * as doctor_connect_listPending from "../doctor/connect/listPending.js";
import type * as doctor_connect_redeemPatientCode from "../doctor/connect/redeemPatientCode.js";
import type * as doctor_connect_sendCode from "../doctor/connect/sendCode.js";
import type * as doctor_connect_startPhone from "../doctor/connect/startPhone.js";
import type * as doctor_gateway from "../doctor/gateway.js";
import type * as doctor_notes_create from "../doctor/notes/create.js";
import type * as doctor_notes_remove from "../doctor/notes/remove.js";
import type * as doctor_notes_update from "../doctor/notes/update.js";
import type * as doctor_patients_get from "../doctor/patients/get.js";
import type * as doctor_patients_list from "../doctor/patients/list.js";
import type * as doctor_profile_getMyProfile from "../doctor/profile/getMyProfile.js";
import type * as doctors_createDoctor from "../doctors/createDoctor.js";
import type * as favorites_addFavoriteFromMeal from "../favorites/addFavoriteFromMeal.js";
import type * as favorites_favoriteSignature from "../favorites/favoriteSignature.js";
import type * as favorites_favoritesConfig from "../favorites/favoritesConfig.js";
import type * as favorites_getFavorite from "../favorites/getFavorite.js";
import type * as favorites_getMealFavorite from "../favorites/getMealFavorite.js";
import type * as favorites_listFavorites from "../favorites/listFavorites.js";
import type * as favorites_removeFavorite from "../favorites/removeFavorite.js";
import type * as foods_createFood from "../foods/createFood.js";
import type * as foods_foodIdentity from "../foods/foodIdentity.js";
import type * as foods_getFoodByIdentity from "../foods/getFoodByIdentity.js";
import type * as foods_getFoodByIdentityInternal from "../foods/getFoodByIdentityInternal.js";
import type * as foods_ingestFoods from "../foods/ingestFoods.js";
import type * as foods_updateFoodHealthScore from "../foods/updateFoodHealthScore.js";
import type * as foods_updateFoodTranslation from "../foods/updateFoodTranslation.js";
import type * as foods_upsertFoods from "../foods/upsertFoods.js";
import type * as glucose_createReading from "../glucose/createReading.js";
import type * as glucose_deleteReading from "../glucose/deleteReading.js";
import type * as glucose_getAllReadings from "../glucose/getAllReadings.js";
import type * as glucose_getLastManualUnit from "../glucose/getLastManualUnit.js";
import type * as glucose_getMonthReadings from "../glucose/getMonthReadings.js";
import type * as glucose_getWeekReadings from "../glucose/getWeekReadings.js";
import type * as glucose_importGlucoseReadings from "../glucose/importGlucoseReadings.js";
import type * as glucose_importHealthKitReadings from "../glucose/importHealthKitReadings.js";
import type * as home_getCurrentUserName from "../home/getCurrentUserName.js";
import type * as home_getCurrentUserRawName from "../home/getCurrentUserRawName.js";
import type * as home_getStreak from "../home/getStreak.js";
import type * as http from "../http.js";
import type * as mealItems_getMealItem from "../mealItems/getMealItem.js";
import type * as mealItems_updateMealItem from "../mealItems/updateMealItem.js";
import type * as meals_analyze_analyzeMealBarcode from "../meals/analyze/analyzeMealBarcode.js";
import type * as meals_analyze_analyzeMealConfig from "../meals/analyze/analyzeMealConfig.js";
import type * as meals_analyze_calculateHealthScore from "../meals/analyze/calculateHealthScore.js";
import type * as meals_analyze_correctMeal from "../meals/analyze/correctMeal.js";
import type * as meals_analyze_correctMealItems from "../meals/analyze/correctMealItems.js";
import type * as meals_analyze_detectMealFromPhoto from "../meals/analyze/detectMealFromPhoto.js";
import type * as meals_analyze_detectMealFromText from "../meals/analyze/detectMealFromText.js";
import type * as meals_analyze_detectMealItems from "../meals/analyze/detectMealItems.js";
import type * as meals_analyze_detectMealItemsFromText from "../meals/analyze/detectMealItemsFromText.js";
import type * as meals_analyze_detectedMeal from "../meals/analyze/detectedMeal.js";
import type * as meals_analyze_processDetectedItems from "../meals/analyze/processDetectedItems.js";
import type * as meals_analyze_processDetectedItemsAction from "../meals/analyze/processDetectedItemsAction.js";
import type * as meals_analyze_searchFdcCandidates from "../meals/analyze/searchFdcCandidates.js";
import type * as meals_analyze_selectCandidates from "../meals/analyze/selectCandidates.js";
import type * as meals_analyze_translateFood from "../meals/analyze/translateFood.js";
import type * as meals_confirmMeal from "../meals/confirmMeal.js";
import type * as meals_countMealsWithoutEatenAt from "../meals/countMealsWithoutEatenAt.js";
import type * as meals_createMeal from "../meals/createMeal.js";
import type * as meals_getMeal from "../meals/getMeal.js";
import type * as meals_getMonthMeals from "../meals/getMonthMeals.js";
import type * as meals_getWeekMeals from "../meals/getWeekMeals.js";
import type * as meals_mealItemsStore from "../meals/mealItemsStore.js";
import type * as meals_ownMeal from "../meals/ownMeal.js";
import type * as meals_replaceMealItems from "../meals/replaceMealItems.js";
import type * as meals_replaceMealItemsInternal from "../meals/replaceMealItemsInternal.js";
import type * as meals_retryProcessDetectedItems from "../meals/retryProcessDetectedItems.js";
import type * as meals_updateMeal from "../meals/updateMeal.js";
import type * as meals_updateMealInternal from "../meals/updateMealInternal.js";
import type * as migrations from "../migrations.js";
import type * as movement_getMonthMovement from "../movement/getMonthMovement.js";
import type * as movement_getWeekMovement from "../movement/getWeekMovement.js";
import type * as movement_syncDays from "../movement/syncDays.js";
import type * as notifications_checkPushReceipts from "../notifications/checkPushReceipts.js";
import type * as notifications_checkScheduledPushes from "../notifications/checkScheduledPushes.js";
import type * as notifications_dedupeTokens from "../notifications/dedupeTokens.js";
import type * as notifications_recordPushToken from "../notifications/recordPushToken.js";
import type * as notifications_removePushToken from "../notifications/removePushToken.js";
import type * as notifications_sendPushNotification from "../notifications/sendPushNotification.js";
import type * as notifications_sendTestPush from "../notifications/sendTestPush.js";
import type * as notifications_skipMealReminder from "../notifications/skipMealReminder.js";
import type * as nutrition_computeNutritionTargets from "../nutrition/computeNutritionTargets.js";
import type * as observers_cancelRequest from "../observers/cancelRequest.js";
import type * as observers_expirePendingLinks from "../observers/expirePendingLinks.js";
import type * as observers_generateCode from "../observers/generateCode.js";
import type * as observers_getIncomingRequests from "../observers/getIncomingRequests.js";
import type * as observers_getMyObservers from "../observers/getMyObservers.js";
import type * as observers_getObservedPatients from "../observers/getObservedPatients.js";
import type * as observers_getPatientHistory from "../observers/getPatientHistory.js";
import type * as observers_getPatientToday from "../observers/getPatientToday.js";
import type * as observers_logAccess from "../observers/logAccess.js";
import type * as observers_redeemCode from "../observers/redeemCode.js";
import type * as observers_regenerateCode from "../observers/regenerateCode.js";
import type * as observers_respondToRequest from "../observers/respondToRequest.js";
import type * as observers_revokeLink from "../observers/revokeLink.js";
import type * as observers_utils_observerSummary from "../observers/utils/observerSummary.js";
import type * as observers_utils_pairLinks from "../observers/utils/pairLinks.js";
import type * as observers_utils_requestObservation from "../observers/utils/requestObservation.js";
import type * as observers_utils_thresholds from "../observers/utils/thresholds.js";
import type * as profiles_completeOnboarding from "../profiles/completeOnboarding.js";
import type * as profiles_defaultProfile from "../profiles/defaultProfile.js";
import type * as profiles_getProfile from "../profiles/getProfile.js";
import type * as profiles_ownProfile from "../profiles/ownProfile.js";
import type * as profiles_syncSubscriptionStatus from "../profiles/syncSubscriptionStatus.js";
import type * as profiles_syncTimezone from "../profiles/syncTimezone.js";
import type * as profiles_updateProStatus from "../profiles/updateProStatus.js";
import type * as profiles_updateProfile from "../profiles/updateProfile.js";
import type * as rateLimit from "../rateLimit.js";
import type * as reports_getMonthlyReport from "../reports/getMonthlyReport.js";
import type * as storage_generateUploadUrl from "../storage/generateUploadUrl.js";
import type * as tables_accessLogs from "../tables/accessLogs.js";
import type * as tables_aggregateRecalcQueue from "../tables/aggregateRecalcQueue.js";
import type * as tables_auditEvents from "../tables/auditEvents.js";
import type * as tables_badges from "../tables/badges.js";
import type * as tables_bloodPressureReadings from "../tables/bloodPressureReadings.js";
import type * as tables_clinics from "../tables/clinics.js";
import type * as tables_dailyAggregates from "../tables/dailyAggregates.js";
import type * as tables_doctorNotes from "../tables/doctorNotes.js";
import type * as tables_doctorSessions from "../tables/doctorSessions.js";
import type * as tables_doctorTotp from "../tables/doctorTotp.js";
import type * as tables_doctors from "../tables/doctors.js";
import type * as tables_favoriteMeals from "../tables/favoriteMeals.js";
import type * as tables_fdcNutrients from "../tables/fdcNutrients.js";
import type * as tables_foods from "../tables/foods.js";
import type * as tables_glucoseReadings from "../tables/glucoseReadings.js";
import type * as tables_mealItems from "../tables/mealItems.js";
import type * as tables_meals from "../tables/meals.js";
import type * as tables_movementData from "../tables/movementData.js";
import type * as tables_observerLinks from "../tables/observerLinks.js";
import type * as tables_phoneConnections from "../tables/phoneConnections.js";
import type * as tables_platformAdmins from "../tables/platformAdmins.js";
import type * as tables_profiles from "../tables/profiles.js";
import type * as tables_pushTokens from "../tables/pushTokens.js";
import type * as tables_weightEntries from "../tables/weightEntries.js";
import type * as testing_getOrCreateReviewerPhoneUser from "../testing/getOrCreateReviewerPhoneUser.js";
import type * as testing_getOrCreateTestUser from "../testing/getOrCreateTestUser.js";
import type * as users_deleteUser from "../users/deleteUser.js";
import type * as users_getNameStatus from "../users/getNameStatus.js";
import type * as users_purgeUserRows from "../users/purgeUserRows.js";
import type * as users_updateUserName from "../users/updateUserName.js";
import type * as utils_authUserLinking from "../utils/authUserLinking.js";
import type * as utils_backfillFoodEmbeddings from "../utils/backfillFoodEmbeddings.js";
import type * as utils_countFoodEmbeddings from "../utils/countFoodEmbeddings.js";
import type * as utils_doctor_doctorLinks from "../utils/doctor/doctorLinks.js";
import type * as utils_doctor_mealFeed from "../utils/doctor/mealFeed.js";
import type * as utils_doctor_notes from "../utils/doctor/notes.js";
import type * as utils_doctor_profileView from "../utils/doctor/profileView.js";
import type * as utils_doctor_series from "../utils/doctor/series.js";
import type * as utils_doctor_statusInputs from "../utils/doctor/statusInputs.js";
import type * as utils_doctor_todayProgress from "../utils/doctor/todayProgress.js";
import type * as utils_importGlucoseBatch from "../utils/importGlucoseBatch.js";
import type * as utils_localDayBoundaries from "../utils/localDayBoundaries.js";
import type * as utils_localMonthBounds from "../utils/localMonthBounds.js";
import type * as utils_localWeekBounds from "../utils/localWeekBounds.js";
import type * as utils_observerAuth from "../utils/observerAuth.js";
import type * as utils_otp from "../utils/otp.js";
import type * as utils_otpErrors from "../utils/otpErrors.js";
import type * as utils_recordWeightEntry from "../utils/recordWeightEntry.js";
import type * as utils_resolveEatenAt from "../utils/resolveEatenAt.js";
import type * as utils_resolveRecordedAt from "../utils/resolveRecordedAt.js";
import type * as utils_streakDays from "../utils/streakDays.js";
import type * as utils_totp from "../utils/totp.js";
import type * as utils_totpAttempt from "../utils/totpAttempt.js";
import type * as utils_totpCrypto from "../utils/totpCrypto.js";
import type * as utils_twilioWhatsApp from "../utils/twilioWhatsApp.js";
import type * as weights_getHistory from "../weights/getHistory.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

/**
 * A utility for referencing Convex functions in your app's API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
declare const fullApi: ApiFromModules<{
  ResendDoctorEmail: typeof ResendDoctorEmail;
  ResendOTP: typeof ResendOTP;
  TelegramOTP: typeof TelegramOTP;
  WhatsAppOTP: typeof WhatsAppOTP;
  "admin/createClinic": typeof admin_createClinic;
  "admin/createPlatformAdmin": typeof admin_createPlatformAdmin;
  "admin/getDoctor": typeof admin_getDoctor;
  "admin/linkClinic": typeof admin_linkClinic;
  "admin/listClinics": typeof admin_listClinics;
  "admin/listDoctors": typeof admin_listDoctors;
  "admin/rejectDoctor": typeof admin_rejectDoctor;
  "admin/resetTotp": typeof admin_resetTotp;
  "admin/sendDecisionEmail": typeof admin_sendDecisionEmail;
  "admin/setRole": typeof admin_setRole;
  "admin/verifyDoctor": typeof admin_verifyDoctor;
  "aggregates/recalcDay": typeof aggregates_recalcDay;
  "aggregates/resolveUserTimezone": typeof aggregates_resolveUserTimezone;
  "aggregates/scheduleDayRecalc": typeof aggregates_scheduleDayRecalc;
  ai: typeof ai;
  auth: typeof auth;
  "badges/checkAndAwardBadges": typeof badges_checkAndAwardBadges;
  "badges/getUnseenBadge": typeof badges_getUnseenBadge;
  "badges/listBadges": typeof badges_listBadges;
  "badges/markBadgeSeen": typeof badges_markBadgeSeen;
  "bloodPressure/countWithoutRecordedAt": typeof bloodPressure_countWithoutRecordedAt;
  "bloodPressure/createReading": typeof bloodPressure_createReading;
  "bloodPressure/deleteReading": typeof bloodPressure_deleteReading;
  "bloodPressure/getAllReadings": typeof bloodPressure_getAllReadings;
  "bloodPressure/getMonthReadings": typeof bloodPressure_getMonthReadings;
  "bloodPressure/getWeekReadings": typeof bloodPressure_getWeekReadings;
  "connect/claimByPhone": typeof connect_claimByPhone;
  "connect/expirePhoneConnections": typeof connect_expirePhoneConnections;
  "connect/utils/claimHook": typeof connect_utils_claimHook;
  "connect/utils/codeHash": typeof connect_utils_codeHash;
  "connect/utils/connectHmac": typeof connect_utils_connectHmac;
  "connect/utils/convertConnection": typeof connect_utils_convertConnection;
  "connect/utils/findPatientByPhone": typeof connect_utils_findPatientByPhone;
  "connect/utils/lifecycle": typeof connect_utils_lifecycle;
  crons: typeof crons;
  "doctor/auth/beginTotpEnrollment": typeof doctor_auth_beginTotpEnrollment;
  "doctor/auth/completeRegistration": typeof doctor_auth_completeRegistration;
  "doctor/auth/confirmTotpEnrollment": typeof doctor_auth_confirmTotpEnrollment;
  "doctor/auth/getMyStage": typeof doctor_auth_getMyStage;
  "doctor/auth/recordSessionStart": typeof doctor_auth_recordSessionStart;
  "doctor/auth/recordSignOut": typeof doctor_auth_recordSignOut;
  "doctor/auth/verifyTotp": typeof doctor_auth_verifyTotp;
  "doctor/checkAuthLimit": typeof doctor_checkAuthLimit;
  "doctor/connect/applySendResult": typeof doctor_connect_applySendResult;
  "doctor/connect/cancel": typeof doctor_connect_cancel;
  "doctor/connect/confirmPhone": typeof doctor_connect_confirmPhone;
  "doctor/connect/getConnection": typeof doctor_connect_getConnection;
  "doctor/connect/issueCode": typeof doctor_connect_issueCode;
  "doctor/connect/listPending": typeof doctor_connect_listPending;
  "doctor/connect/redeemPatientCode": typeof doctor_connect_redeemPatientCode;
  "doctor/connect/sendCode": typeof doctor_connect_sendCode;
  "doctor/connect/startPhone": typeof doctor_connect_startPhone;
  "doctor/gateway": typeof doctor_gateway;
  "doctor/notes/create": typeof doctor_notes_create;
  "doctor/notes/remove": typeof doctor_notes_remove;
  "doctor/notes/update": typeof doctor_notes_update;
  "doctor/patients/get": typeof doctor_patients_get;
  "doctor/patients/list": typeof doctor_patients_list;
  "doctor/profile/getMyProfile": typeof doctor_profile_getMyProfile;
  "doctors/createDoctor": typeof doctors_createDoctor;
  "favorites/addFavoriteFromMeal": typeof favorites_addFavoriteFromMeal;
  "favorites/favoriteSignature": typeof favorites_favoriteSignature;
  "favorites/favoritesConfig": typeof favorites_favoritesConfig;
  "favorites/getFavorite": typeof favorites_getFavorite;
  "favorites/getMealFavorite": typeof favorites_getMealFavorite;
  "favorites/listFavorites": typeof favorites_listFavorites;
  "favorites/removeFavorite": typeof favorites_removeFavorite;
  "foods/createFood": typeof foods_createFood;
  "foods/foodIdentity": typeof foods_foodIdentity;
  "foods/getFoodByIdentity": typeof foods_getFoodByIdentity;
  "foods/getFoodByIdentityInternal": typeof foods_getFoodByIdentityInternal;
  "foods/ingestFoods": typeof foods_ingestFoods;
  "foods/updateFoodHealthScore": typeof foods_updateFoodHealthScore;
  "foods/updateFoodTranslation": typeof foods_updateFoodTranslation;
  "foods/upsertFoods": typeof foods_upsertFoods;
  "glucose/createReading": typeof glucose_createReading;
  "glucose/deleteReading": typeof glucose_deleteReading;
  "glucose/getAllReadings": typeof glucose_getAllReadings;
  "glucose/getLastManualUnit": typeof glucose_getLastManualUnit;
  "glucose/getMonthReadings": typeof glucose_getMonthReadings;
  "glucose/getWeekReadings": typeof glucose_getWeekReadings;
  "glucose/importGlucoseReadings": typeof glucose_importGlucoseReadings;
  "glucose/importHealthKitReadings": typeof glucose_importHealthKitReadings;
  "home/getCurrentUserName": typeof home_getCurrentUserName;
  "home/getCurrentUserRawName": typeof home_getCurrentUserRawName;
  "home/getStreak": typeof home_getStreak;
  http: typeof http;
  "mealItems/getMealItem": typeof mealItems_getMealItem;
  "mealItems/updateMealItem": typeof mealItems_updateMealItem;
  "meals/analyze/analyzeMealBarcode": typeof meals_analyze_analyzeMealBarcode;
  "meals/analyze/analyzeMealConfig": typeof meals_analyze_analyzeMealConfig;
  "meals/analyze/calculateHealthScore": typeof meals_analyze_calculateHealthScore;
  "meals/analyze/correctMeal": typeof meals_analyze_correctMeal;
  "meals/analyze/correctMealItems": typeof meals_analyze_correctMealItems;
  "meals/analyze/detectMealFromPhoto": typeof meals_analyze_detectMealFromPhoto;
  "meals/analyze/detectMealFromText": typeof meals_analyze_detectMealFromText;
  "meals/analyze/detectMealItems": typeof meals_analyze_detectMealItems;
  "meals/analyze/detectMealItemsFromText": typeof meals_analyze_detectMealItemsFromText;
  "meals/analyze/detectedMeal": typeof meals_analyze_detectedMeal;
  "meals/analyze/processDetectedItems": typeof meals_analyze_processDetectedItems;
  "meals/analyze/processDetectedItemsAction": typeof meals_analyze_processDetectedItemsAction;
  "meals/analyze/searchFdcCandidates": typeof meals_analyze_searchFdcCandidates;
  "meals/analyze/selectCandidates": typeof meals_analyze_selectCandidates;
  "meals/analyze/translateFood": typeof meals_analyze_translateFood;
  "meals/confirmMeal": typeof meals_confirmMeal;
  "meals/countMealsWithoutEatenAt": typeof meals_countMealsWithoutEatenAt;
  "meals/createMeal": typeof meals_createMeal;
  "meals/getMeal": typeof meals_getMeal;
  "meals/getMonthMeals": typeof meals_getMonthMeals;
  "meals/getWeekMeals": typeof meals_getWeekMeals;
  "meals/mealItemsStore": typeof meals_mealItemsStore;
  "meals/ownMeal": typeof meals_ownMeal;
  "meals/replaceMealItems": typeof meals_replaceMealItems;
  "meals/replaceMealItemsInternal": typeof meals_replaceMealItemsInternal;
  "meals/retryProcessDetectedItems": typeof meals_retryProcessDetectedItems;
  "meals/updateMeal": typeof meals_updateMeal;
  "meals/updateMealInternal": typeof meals_updateMealInternal;
  migrations: typeof migrations;
  "movement/getMonthMovement": typeof movement_getMonthMovement;
  "movement/getWeekMovement": typeof movement_getWeekMovement;
  "movement/syncDays": typeof movement_syncDays;
  "notifications/checkPushReceipts": typeof notifications_checkPushReceipts;
  "notifications/checkScheduledPushes": typeof notifications_checkScheduledPushes;
  "notifications/dedupeTokens": typeof notifications_dedupeTokens;
  "notifications/recordPushToken": typeof notifications_recordPushToken;
  "notifications/removePushToken": typeof notifications_removePushToken;
  "notifications/sendPushNotification": typeof notifications_sendPushNotification;
  "notifications/sendTestPush": typeof notifications_sendTestPush;
  "notifications/skipMealReminder": typeof notifications_skipMealReminder;
  "nutrition/computeNutritionTargets": typeof nutrition_computeNutritionTargets;
  "observers/cancelRequest": typeof observers_cancelRequest;
  "observers/expirePendingLinks": typeof observers_expirePendingLinks;
  "observers/generateCode": typeof observers_generateCode;
  "observers/getIncomingRequests": typeof observers_getIncomingRequests;
  "observers/getMyObservers": typeof observers_getMyObservers;
  "observers/getObservedPatients": typeof observers_getObservedPatients;
  "observers/getPatientHistory": typeof observers_getPatientHistory;
  "observers/getPatientToday": typeof observers_getPatientToday;
  "observers/logAccess": typeof observers_logAccess;
  "observers/redeemCode": typeof observers_redeemCode;
  "observers/regenerateCode": typeof observers_regenerateCode;
  "observers/respondToRequest": typeof observers_respondToRequest;
  "observers/revokeLink": typeof observers_revokeLink;
  "observers/utils/observerSummary": typeof observers_utils_observerSummary;
  "observers/utils/pairLinks": typeof observers_utils_pairLinks;
  "observers/utils/requestObservation": typeof observers_utils_requestObservation;
  "observers/utils/thresholds": typeof observers_utils_thresholds;
  "profiles/completeOnboarding": typeof profiles_completeOnboarding;
  "profiles/defaultProfile": typeof profiles_defaultProfile;
  "profiles/getProfile": typeof profiles_getProfile;
  "profiles/ownProfile": typeof profiles_ownProfile;
  "profiles/syncSubscriptionStatus": typeof profiles_syncSubscriptionStatus;
  "profiles/syncTimezone": typeof profiles_syncTimezone;
  "profiles/updateProStatus": typeof profiles_updateProStatus;
  "profiles/updateProfile": typeof profiles_updateProfile;
  rateLimit: typeof rateLimit;
  "reports/getMonthlyReport": typeof reports_getMonthlyReport;
  "storage/generateUploadUrl": typeof storage_generateUploadUrl;
  "tables/accessLogs": typeof tables_accessLogs;
  "tables/aggregateRecalcQueue": typeof tables_aggregateRecalcQueue;
  "tables/auditEvents": typeof tables_auditEvents;
  "tables/badges": typeof tables_badges;
  "tables/bloodPressureReadings": typeof tables_bloodPressureReadings;
  "tables/clinics": typeof tables_clinics;
  "tables/dailyAggregates": typeof tables_dailyAggregates;
  "tables/doctorNotes": typeof tables_doctorNotes;
  "tables/doctorSessions": typeof tables_doctorSessions;
  "tables/doctorTotp": typeof tables_doctorTotp;
  "tables/doctors": typeof tables_doctors;
  "tables/favoriteMeals": typeof tables_favoriteMeals;
  "tables/fdcNutrients": typeof tables_fdcNutrients;
  "tables/foods": typeof tables_foods;
  "tables/glucoseReadings": typeof tables_glucoseReadings;
  "tables/mealItems": typeof tables_mealItems;
  "tables/meals": typeof tables_meals;
  "tables/movementData": typeof tables_movementData;
  "tables/observerLinks": typeof tables_observerLinks;
  "tables/phoneConnections": typeof tables_phoneConnections;
  "tables/platformAdmins": typeof tables_platformAdmins;
  "tables/profiles": typeof tables_profiles;
  "tables/pushTokens": typeof tables_pushTokens;
  "tables/weightEntries": typeof tables_weightEntries;
  "testing/getOrCreateReviewerPhoneUser": typeof testing_getOrCreateReviewerPhoneUser;
  "testing/getOrCreateTestUser": typeof testing_getOrCreateTestUser;
  "users/deleteUser": typeof users_deleteUser;
  "users/getNameStatus": typeof users_getNameStatus;
  "users/purgeUserRows": typeof users_purgeUserRows;
  "users/updateUserName": typeof users_updateUserName;
  "utils/authUserLinking": typeof utils_authUserLinking;
  "utils/backfillFoodEmbeddings": typeof utils_backfillFoodEmbeddings;
  "utils/countFoodEmbeddings": typeof utils_countFoodEmbeddings;
  "utils/doctor/doctorLinks": typeof utils_doctor_doctorLinks;
  "utils/doctor/mealFeed": typeof utils_doctor_mealFeed;
  "utils/doctor/notes": typeof utils_doctor_notes;
  "utils/doctor/profileView": typeof utils_doctor_profileView;
  "utils/doctor/series": typeof utils_doctor_series;
  "utils/doctor/statusInputs": typeof utils_doctor_statusInputs;
  "utils/doctor/todayProgress": typeof utils_doctor_todayProgress;
  "utils/importGlucoseBatch": typeof utils_importGlucoseBatch;
  "utils/localDayBoundaries": typeof utils_localDayBoundaries;
  "utils/localMonthBounds": typeof utils_localMonthBounds;
  "utils/localWeekBounds": typeof utils_localWeekBounds;
  "utils/observerAuth": typeof utils_observerAuth;
  "utils/otp": typeof utils_otp;
  "utils/otpErrors": typeof utils_otpErrors;
  "utils/recordWeightEntry": typeof utils_recordWeightEntry;
  "utils/resolveEatenAt": typeof utils_resolveEatenAt;
  "utils/resolveRecordedAt": typeof utils_resolveRecordedAt;
  "utils/streakDays": typeof utils_streakDays;
  "utils/totp": typeof utils_totp;
  "utils/totpAttempt": typeof utils_totpAttempt;
  "utils/totpCrypto": typeof utils_totpCrypto;
  "utils/twilioWhatsApp": typeof utils_twilioWhatsApp;
  "weights/getHistory": typeof weights_getHistory;
}>;
declare const fullApiWithMounts: typeof fullApi;

export declare const api: FilterApi<
  typeof fullApiWithMounts,
  FunctionReference<any, "public">
>;
export declare const internal: FilterApi<
  typeof fullApiWithMounts,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: {
    lib: {
      checkRateLimit: FunctionReference<
        "query",
        "internal",
        {
          config:
            | {
                capacity?: number;
                kind: "token bucket";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: null;
              }
            | {
                capacity?: number;
                kind: "fixed window";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: number;
              };
          count?: number;
          key?: string;
          name: string;
          reserve?: boolean;
          throws?: boolean;
        },
        { ok: true; retryAfter?: number } | { ok: false; retryAfter: number }
      >;
      clearAll: FunctionReference<
        "mutation",
        "internal",
        { before?: number },
        null
      >;
      getServerTime: FunctionReference<"mutation", "internal", {}, number>;
      getValue: FunctionReference<
        "query",
        "internal",
        {
          config:
            | {
                capacity?: number;
                kind: "token bucket";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: null;
              }
            | {
                capacity?: number;
                kind: "fixed window";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: number;
              };
          key?: string;
          name: string;
          sampleShards?: number;
        },
        {
          config:
            | {
                capacity?: number;
                kind: "token bucket";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: null;
              }
            | {
                capacity?: number;
                kind: "fixed window";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: number;
              };
          shard: number;
          ts: number;
          value: number;
        }
      >;
      rateLimit: FunctionReference<
        "mutation",
        "internal",
        {
          config:
            | {
                capacity?: number;
                kind: "token bucket";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: null;
              }
            | {
                capacity?: number;
                kind: "fixed window";
                maxReserved?: number;
                period: number;
                rate: number;
                shards?: number;
                start?: number;
              };
          count?: number;
          key?: string;
          name: string;
          reserve?: boolean;
          throws?: boolean;
        },
        { ok: true; retryAfter?: number } | { ok: false; retryAfter: number }
      >;
      resetRateLimit: FunctionReference<
        "mutation",
        "internal",
        { key?: string; name: string },
        null
      >;
    };
    time: {
      getServerTime: FunctionReference<"mutation", "internal", {}, number>;
    };
  };
  migrations: {
    lib: {
      cancel: FunctionReference<
        "mutation",
        "internal",
        { name: string },
        {
          batchSize?: number;
          cursor?: string | null;
          error?: string;
          isDone: boolean;
          latestEnd?: number;
          latestStart: number;
          name: string;
          next?: Array<string>;
          processed: number;
          state: "inProgress" | "success" | "failed" | "canceled" | "unknown";
        }
      >;
      cancelAll: FunctionReference<
        "mutation",
        "internal",
        { sinceTs?: number },
        Array<{
          batchSize?: number;
          cursor?: string | null;
          error?: string;
          isDone: boolean;
          latestEnd?: number;
          latestStart: number;
          name: string;
          next?: Array<string>;
          processed: number;
          state: "inProgress" | "success" | "failed" | "canceled" | "unknown";
        }>
      >;
      clearAll: FunctionReference<
        "mutation",
        "internal",
        { before?: number },
        null
      >;
      getStatus: FunctionReference<
        "query",
        "internal",
        { limit?: number; names?: Array<string> },
        Array<{
          batchSize?: number;
          cursor?: string | null;
          error?: string;
          isDone: boolean;
          latestEnd?: number;
          latestStart: number;
          name: string;
          next?: Array<string>;
          processed: number;
          state: "inProgress" | "success" | "failed" | "canceled" | "unknown";
        }>
      >;
      migrate: FunctionReference<
        "mutation",
        "internal",
        {
          batchSize?: number;
          cursor?: string | null;
          dryRun: boolean;
          fnHandle: string;
          name: string;
          next?: Array<{ fnHandle: string; name: string }>;
        },
        {
          batchSize?: number;
          cursor?: string | null;
          error?: string;
          isDone: boolean;
          latestEnd?: number;
          latestStart: number;
          name: string;
          next?: Array<string>;
          processed: number;
          state: "inProgress" | "success" | "failed" | "canceled" | "unknown";
        }
      >;
    };
  };
};
