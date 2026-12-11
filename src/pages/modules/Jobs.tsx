import React from 'react';
import { ServiceDirectoryTemplate } from '../../components/common/MasterServiceTemplate/ServiceDirectoryTemplate';

interface JobsProps {
  initialType?: string;
}

const Jobs: React.FC<JobsProps> = ({ initialType }) => {
  return (
    <ServiceDirectoryTemplate
      serviceKeyParam="job"
      canonicalPath="/jobs"
      seoTitle="চাকরির খবর ও নিয়োগ বিজ্ঞপ্তি"
      seoDescription="পুঠিয়া উপজেলার সর্বশেষ সরকারি ও বেসরকারি চাকরির খবর, শূন্য পদের তালিকা, সরকারি নিয়োগ বিজ্ঞপ্তি এবং ক্যারিয়ার সুযোগ।"
    />
  );
};

export default Jobs;
