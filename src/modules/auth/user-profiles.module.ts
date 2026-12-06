import { Module } from '@nestjs/common';
import { DrizzleUserProfileStore } from './infrastructure/persistence/drizzle-user-profile.store';
import { USER_PROFILE_STORE } from './public/user-profile-store';

/**
 * Hosts the profile port on its own, so profile modules can import it without
 * pulling in AuthModule's controllers, JWT setup and global guards.
 */
@Module({
  providers: [
    { provide: USER_PROFILE_STORE, useClass: DrizzleUserProfileStore },
  ],
  exports: [USER_PROFILE_STORE],
})
export class UserProfilesModule {}
